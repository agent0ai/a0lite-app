"""Exercise the installed app plugin and Pipe without credentials or network."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


cli = Path(sys.argv[1]).absolute()
with tempfile.TemporaryDirectory() as tmp:
    project = Path(tmp) / 'Project with spaces'
    project.mkdir()
    env = dict(os.environ, HOME=tmp, A0LITE_HOME=tmp + '/agent')
    env.pop('A0LITE_SESSION', None)

    def run(*args, cwd=project, **request):
        output = subprocess.check_output([cli, *args], input=json.dumps(request) + '\n',
                                         text=True, env=env, cwd=cwd, timeout=15, stderr=subprocess.PIPE)
        return [json.loads(line) for line in output.splitlines()]

    def state(**request):
        return run('app-state', **request)[0]

    initial = state()
    assert initial['plugins']['a0lite/app']['title'] == 'A0 Lite Desktop'
    assert initial['plugins']['a0lite/app']['description'] and initial['extensions']['skills']['description']
    assert initial['providers']['codex']['codex'] and not initial['signedIn']
    commands = {c['names'][0]: c for c in initial['commands']}
    assert not {'app-state', 'app-login'}.intersection(commands)
    assert commands['info']['description'] and 'shared' in commands['init']['options']
    state(action='settings', provider='openrouter', model='shared')
    state(action='settings', project=True, provider='openai', model='private')
    assert state()['model'] == 'private' and state(cwd=tmp)['model'] == 'shared'
    state(action='settings', project=True, inherit=True)
    assert state()['model'] == 'shared'
    state(action='write', project=True, text='Be concise.')
    skill = Path(state(project=True)['root']) / 'skills/review/SKILL.md'
    skill.parent.mkdir(parents=True)
    skill.write_text('---\nname: Review\ndescription: Check changes\n---\n')
    try:
        state(action='write', project=True, skill='review', text='Not allowed')
    except subprocess.CalledProcessError:
        pass
    else:
        raise AssertionError('Skill edits must be rejected')
    assert state(project=True)['instructions'] == 'Be concise.'
    assert state()['skills']['review'] == {'title': 'Review', 'description': 'Check changes'}
    assert 'review' not in state(cwd=tmp)['skills']
    start, reply = run('--isolated', 'pipe', command='/model')
    assert 'shared' in reply['output']
    resumed, reply = run('--isolated', 'resume', start['session'], 'pipe', command='/info')
    assert start == resumed and str(project) in reply['output']
    folder = Path(env['A0LITE_HOME']) / 'chats' / start['session']
    assert folder.is_dir()
    history = [dict(role='user', content='First'), dict(role='assistant', content='OK'),
               dict(role='user', content='Second'), dict(role='assistant', content='OK'),
               dict(role='user', content='Later')]
    (folder / 'messages.jsonl').write_text(''.join(json.dumps(m) + '\n' for m in history))
    branch = state(action='branch-chat', session=start['session'], role='assistant', text='OK', occurrence=2)
    branch_file = folder.parent / branch['session'] / 'messages.jsonl'
    assert branch != start and list(map(json.loads, branch_file.read_text().splitlines())) == history[:4]
    try:
        state(action='delete-chats', sessions=[start['session'], '../config'])
    except subprocess.CalledProcessError:
        assert folder.is_dir()
    else:
        raise AssertionError('Invalid session accepted')
    state(action='delete-chats', sessions=[start['session']])
    assert not folder.exists() and project.is_dir() and state()['model'] == 'shared'
    assert run('--isolated', 'resume', branch['session'], 'pipe', command='/info')[0] == branch
    print('App plugin, scopes, instructions, skill, slash commands, resume, branching and deletion passed.')
