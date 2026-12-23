"""Exercise the installed app plugin and Pipe without credentials or network."""

import json
import os
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path


cli = Path(sys.argv[1]).absolute()
with tempfile.TemporaryDirectory() as tmp:
    project = Path(tmp) / 'Projekt s mezerami a diakritikou Žluťoučký'
    project.mkdir()
    env = dict(os.environ, HOME=tmp, A0LITE_HOME=tmp + '/agent')
    env.pop('A0LITE_SESSION', None)

    def run(*args, cwd=project, **request):
        output = subprocess.check_output([cli, *args], input=json.dumps(request) + '\n',
                                         text=True, env=env, cwd=cwd, timeout=15, stderr=subprocess.PIPE)
        return [json.loads(line) for line in output.splitlines()]

    chats = Path(env['A0LITE_HOME']) / 'chats'

    def history_snapshot():
        return {folder.name: {f.name: f.read_bytes() for f in folder.iterdir()
                              if f.name in ('meta.json', 'inputs.json', 'scrollback.jsonl', 'messages.jsonl')}
                for folder in chats.glob('*')}

    def state(**request):
        if request.get('action') != 'settings':
            return run('app-state', **request)[0]
        before = history_snapshot()
        try:
            return run('app-state', **request)[0]
        finally:
            assert history_snapshot() == before, 'Settings changed saved chats'

    initial = state()
    assert initial['plugins']['a0lite/app']['title'] == 'A0 Lite Desktop'
    assert initial['plugins']['a0lite/app']['description'] and initial['extensions']['skills']['description']
    assert initial['providers']['codex']['codex'] and not initial['signedIn']
    commands = {c['names'][0]: c for c in initial['commands']}
    assert not {'app-state', 'app-login', 'acp', 'pipe', 'exit', 'resume', 'redraw'}.intersection(commands)
    assert commands['info']['description'] and 'shared' in commands['init']['options']
    limits = dict(compact=64000, limit=96000)
    state(action='settings', project=True, composer=True, provider='openrouter', model='first', limits=limits)
    assert state(cwd=tmp)['limits'] == state(project=True)['limits'] == limits
    try:
        state(action='settings', project=True, provider='openrouter', model='bad', limits=dict(compact=10, limit=10))
    except subprocess.CalledProcessError:
        assert state(project=True)['limits'] == limits
    else:
        raise AssertionError('Invalid context limits accepted')
    assert state(cwd=tmp)['model'] == 'first'
    assert 'defaultUrl' not in initial['providers']['openrouter']
    assert initial['providers']['ollama']['defaultUrl'] == 'http://localhost:11434/v1'
    endpoint = 'http://localhost:4321/v1'
    state(action='settings', provider='ollama', model='test', url=endpoint)
    assert state(project=True)['providers']['ollama']['defaultUrl'] == endpoint
    state(action='settings', project=True, provider='ollama', model='test', url=endpoint + '/local', key='synthetic')
    assert state(project=True)['providers']['ollama']['url'] == endpoint + '/local'
    assert state()['providers']['ollama']['url'] == endpoint
    state(action='settings', project=True, provider='ollama', model='test', url='')
    restored = state(project=True)['providers']['ollama']
    assert restored['configured'] and not restored['url'] and restored['defaultUrl'] == endpoint
    state(action='settings', provider='ollama', model='test', url='')
    assert state()['providers']['ollama']['defaultUrl'] == 'http://localhost:11434/v1'
    state(action='settings', project=True, inherit=True)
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
    resumed, reply = run('--isolated', '--chat=' + start['session'], 'pipe', command='/info')
    assert start == resumed and str(project) in reply['output']
    folder = chats / start['session']
    assert folder.is_dir()
    run('--isolated', '--chat=' + start['session'], 'pipe', command='/title Original')
    state(action='settings', project=True, provider='openai', model='new-default', key='synthetic', limits=dict(compact='50k', limit='60k'))
    assert state(project=True)['limits'] == dict(compact=50000, limit=60000)
    assert state(**start)['limits'] == limits
    assert state(**start)['model'] == 'shared' and state(**start)['provider'] == 'openrouter'
    state(action='settings', project=True, inherit=True)
    other = run('--isolated', 'pipe', command='/model')[0]
    empty = run('--isolated', 'pipe', command='/provider openai')[0]
    assert state(**empty)['model'] == '' and state(**empty)['provider'] == 'openai'
    state(action='settings', project=True, composer=True, provider='openai', model='chosen',
          sessions=[other['session'], empty['session']], limits=dict(compact='40k', limit='80k'), **start)
    assert state(**start)['limits'] == state(project=True)['limits'] == dict(compact=40000, limit=80000)
    assert state(**other)['limits'] == state(cwd=tmp)['limits'] == limits
    run('--isolated', '--chat=' + start['session'], 'pipe', command='/context 30k 70k')
    assert state(**start)['limits'] == dict(compact=30000, limit=70000)
    assert state(**start)['model'] == state()['model'] == state(**empty)['model'] == 'chosen'
    assert state(**other)['model'] == state(cwd=tmp)['model'] == 'shared'
    run('--isolated', '--chat=' + start['session'], 'pipe', command='/model override')
    assert state(**start)['model'] == 'override' and state()['model'] == 'chosen'
    state(action='settings', project=True, inherit=True)
    assert state(**start)['provider'] == 'openai' and state(**start)['model'] == 'override'
    assert state(action='steer', **start, turn='expired', take=['missing'], interrupt=True) is False
    history = [dict(role='user', content='First'), dict(role='assistant', content='OK'),
               dict(role='user', content='Second'), dict(role='assistant', content='OK'),
               dict(role='user', content='Later')]
    (folder / 'messages.jsonl').write_text(''.join(json.dumps(m) + '\n' for m in history))
    branch = state(action='branch-chat', session=start['session'], role='assistant', text='OK', occurrence=2)
    assert state(**branch)['model'] == 'override' and state(**branch)['limits'] == state(**start)['limits']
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
    assert run('--isolated', '--chat=' + branch['session'], 'pipe', command='/info')[0] == branch
    def preview():
        return state(action='project-preview')

    def decide(view, selected):
        state(action='trust', snapshot=view['snapshot'], choices=[d['path'] in selected for d in view['folders']])

    path = str(project.resolve())
    assert not any(d['path'] == path for d in preview()['folders'])
    (project / 'AGENTS.md').write_text('Shared instructions')
    extension = project / '.a0lite/extensions/example.py'
    extension.parent.mkdir(parents=True)
    extension.write_text('raise RuntimeError("Not trusted")')
    shared = project / '.agents/skills/design/SKILL.md'
    shared.parent.mkdir(parents=True)
    shared.touch()
    view = preview()
    assert view['folders'][0]['groups'] == {'Instructions': ['AGENTS.md'], 'Extensions': ['example.py'],
                                 'Skills': ['.agents/skills/design']}
    assert view['folders'][0]['path'] == path and view['folders'][0]['trusted'] is None
    decide(view, [])
    assert preview()['folders'][0]['trusted'] is False and path + '/AGENTS.md' not in state()['context']
    extension.unlink()
    shared.unlink()
    decide(preview(), [path])
    assert path + '/AGENTS.md' in state()['context']
    for form in ('NFC', 'NFD'):
        name = unicodedata.normalize(form, path + '/AGENTS.md')
        assert state(action='read', file=name)['text'] == 'Shared instructions'
    parent = project.parent / 'AGENTS.md'
    parent.write_text('Parent instructions')
    above = str(parent.parent.resolve())
    assert preview()['folders'][1]['path'] == above and preview()['folders'][1]['trusted'] is None
    assert str(parent.resolve()) not in state()['context']
    try:
        decide(view, [path])
    except subprocess.CalledProcessError:
        pass
    else:
        raise AssertionError('Stale trust choices accepted')
    decide(preview(), [above])
    assert str(parent.resolve()) in state()['context'] and path + '/AGENTS.md' not in state()['context']
    try:
        state(action='read', file=name)
    except subprocess.CalledProcessError:
        pass
    else:
        raise AssertionError('Read instructions after trust was revoked')
    extra = project.parent / '.a0lite/AGENTS.md'
    extra.parent.mkdir(exist_ok=True)
    extra.write_text('Later instructions')
    assert str(extra.resolve()) in state()['context']
    decide(preview(), [path])
    # Exercise a real exec during a turn without calling a model.
    extension.write_text("""
from pathlib import Path
from core.extensions import before
from extensions import agent, commands

@before('extensions.agent.work')
def reload_once(call):
    marker = Path('reloaded')
    if not marker.exists():
        marker.touch()
        commands.reload('')
    call.result = None
    agent.say('Back online')
""")
    events = run('--isolated', 'pipe', message='Reload now')
    assert [e for e in events if 'session' in e] == [events[0]]
    assert events.count({'assistant': 'Back online'}) == 1 and events[-1] == {'done': True}
    assert len({e['steering'] for e in events if 'steering' in e}) == 2
    resumed, reply = run('--isolated', 'resume', events[0]['session'], 'pipe', command='/reload')
    assert resumed == events[0] and reply['code'] == 0
    events = run('--isolated', '--chat=' + resumed['session'], 'pipe', command='/continue')
    assert events[0] == resumed and events[1]['turn'] and events[-1] == {'done': True}
    assert events.count({'assistant': 'Back online'}) == 1
    print('App plugin, scopes, instructions, trust, skill, slash commands, resume, reload, branching and deletion passed.')
