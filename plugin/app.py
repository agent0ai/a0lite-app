"""A0 Lite's native host. Keep discovery and config semantics in the CLI."""

import asyncio
import json
import os
import re
import shutil
import sys
from contextvars import ContextVar
from pathlib import Path
from uuid import uuid4

from core import VERSION, commands, config, paths, plugins
from core.extensions import after, before, wrap
from extensions import context, llm, skills


@after("extensions.agent.sections")
def native(call):
    call.result["app"] = "You're running in the A0 Lite native app."


# Pipe suppresses the terminal progress renderer. Forward the same state changes,
# not the contents of the model's reasoning or partial tool arguments.
phase = ""


def progress(text):
    from plugins.a0lite.pipe.extensions import pipe

    global phase
    if pipe.output and text != phase:
        phase = text
        pipe.write({"phase": text})


@after("extensions.agent.state")
def agent_state(call):
    progress(call.args[0] or "Working")


@after("extensions.llm.calling")
def writing_call(call):
    progress("Writing")


@after("extensions.llm.waiting")
def retrying(call):
    progress("Retrying")


# Concurrent calls can share a title. Keep arguments task-local until Step exists.
arguments = ContextVar("arguments", default="")


@wrap("extensions.tools.run")
async def track(call, proceed):
    token = arguments.set(call.args[0]["function"].get("arguments", ""))
    try:
        return await proceed()
    finally:
        arguments.reset(token)


@after("extensions.tools.start", order=100)
def started(call):
    from plugins.a0lite.pipe.extensions import pipe

    if pipe.output:
        step = call.result
        step._extras["app"] = uid = uuid4().hex
        # Immediately enrich Pipe's plain tool line, retaining compatibility with older hosts.
        pipe.write({"toolStart": {"id": uid, "name": step.tool, "input": arguments.get()}})


@after("extensions.tools.finish")
def finished(call):
    from plugins.a0lite.pipe.extensions import pipe

    step = call.args[0]
    if uid := step._extras.get("app"):
        pipe.write({"toolEnd": {"id": uid, "ok": step.ok, "seconds": step.took, "output": step.output}})


@wrap("core.config.set_env")
def shared_login(call, proceed):
    """Pipe isolates chat settings, but a rotating ChatGPT refresh token belongs to the app."""
    if call.args[0] not in {"CODEX_ACCESS_TOKEN", "CODEX_REFRESH_TOKEN"}:
        return proceed()
    previous = config.local
    try:
        config.local = None
        return proceed()
    finally:
        config.local = previous


@commands.command("app-login", "Sign in to ChatGPT from the native app")
async def login(args):
    from plugins.a0lite.codex.extensions import codex

    # Adapt only the CLI device-code dialog. Codex owns polling, exchange and storage.
    @before("extensions.input.run")
    async def show(call):
        box = call.args[0]
        loop = asyncio.get_running_loop()
        box.finished = loop.create_future()
        print(json.dumps({"label": box.label}), flush=True)
        loop.add_reader(sys.stdin, box.finished.cancel)
        try:
            call.result = await box.finished
        finally:
            loop.remove_reader(sys.stdin)

    @before("extensions.input.draw")
    def failure(call):
        box = call.args[0]
        if not box.finished.done():
            box.finished.set_exception(RuntimeError(box.note))
        call.result = None

    try:
        await codex.login()
    except asyncio.CancelledError:
        return 1
    except Exception as error:
        print(json.dumps({"error": str(error)}), flush=True)
        return 1


def write_settings(root, data):
    config.local = root
    if data.get("inherit"):
        config.forget("provider")
        config.forget("model")
        return
    if not data["model"].strip():
        raise ValueError("Enter a model ID.")
    provider = llm.providers()[data["provider"]]
    values = {"provider": provider.name, "model": data["model"].strip()}
    if provider.api == "codex":
        if not signed_in():
            raise ValueError("Sign in to ChatGPT first.")
    elif key := data.get("key", "").strip():
        if "\n" in key or "\r" in key:
            raise ValueError("This provider needs a single-line environment key setting.")
        variable = "A0_APP_" + re.sub(r"\W", "_", provider.name).upper() + "_KEY"
        config.set_env(variable, key)
        values["providers"] = {provider.name: {"key": "$" + variable}}
    config.save(values)


def signed_in():
    return {"CODEX_ACCESS_TOKEN", "CODEX_REFRESH_TOKEN"} <= config.variables(paths.personal()).keys()


def inspect(root):
    instructions = root / "AGENTS.md"
    settings = config.load()
    local = config.read(root / "config.json")
    providers = llm.providers()
    return dict(
        version=VERSION, cwd=str(Path.cwd()), root=str(root),
        model=settings.get("model", ""), provider=settings.get("provider", ""),
        own={k: local.get(k, "") for k in ("provider", "model")},
        signedIn=signed_in(),
        providers={k: {"title": p.title, "codex": p.api == "codex",
                       "configured": p.key.startswith("$") and bool(os.getenv(p.key[1:]))}
                   for k, p in providers.items()},
        instructions=instructions.read_text() if instructions.exists() else "",
        context=[str(f) for f in context.files()], globalRoot=str(paths.personal()),
        skills={k: dict(title=s.title, description=s.description) for k, s in sorted(skills.skills.items())},
        plugins={p.name: dict(title=p.meta.get("title"), description=p.meta.get("description"))
                 for p in plugins.loaded},
        extensions={k.removeprefix("extensions."): dict(description=" ".join((module.__doc__ or "").split("\n\n")[0].split()))
                    for k, module in sorted(sys.modules.items()) if k.startswith("extensions.") and k.count(".") == 1},
        folders={str(d): paths.trust(d) for d in paths.projects()},
        commands=[dict(names=[c.name, *c.aliases], description=c.description, options=c.options)
                  for c in commands.list_commands().values() if c.name not in {"app-state", "app-login"}],
    )


def branch_chat(data):
    """Keep the CLI conversation up to the selected visible message, including prior tool results."""
    from extensions import chat

    uid = data["session"]
    if not re.fullmatch(r"[a-z0-9]{10}", uid) or data["role"] not in ("user", "assistant"):
        raise ValueError("Invalid branch point")
    source = chat.folder(uid)
    if source.is_symlink() or source.parent.is_symlink():
        raise ValueError("Unexpected chat directory link")
    # Compaction archives earlier generations as messages.1.jsonl, messages.2.jsonl, ...
    archives = sorted((p for p in source.glob("messages.*.jsonl") if p.stem.removeprefix("messages.").isdigit()),
                      key=lambda p: int(p.stem.removeprefix("messages.")))
    remaining = data["occurrence"]
    if not isinstance(remaining, int) or remaining < 1:
        raise ValueError("Invalid message occurrence")
    for generation, file in enumerate([*archives, source / "messages.jsonl"]):
        if file.is_symlink():
            raise ValueError("Unexpected chat history link")
        history = []
        with file.open(encoding="utf-8") as stream:
            for line in stream:
                message = json.loads(line)
                history.append(message)
                content = message.get("content")
                if isinstance(content, list):
                    content = next((part.get("text") for part in content if part.get("type") == "text"), None)
                if message["role"] == data["role"] and content == data["text"]:
                    remaining -= 1
                    if not remaining:
                        break
        if not remaining:
            break
    else:
        raise ValueError("Message not found in saved chat")

    # Text preceding a tool group must not leave unanswered calls in the branch.
    if history[-1].get("tool_calls"):
        history[-1] = {"role": "assistant", "content": history[-1]["content"]}
    info = chat.fresh(chat.identifier())
    target = chat.folder(info["id"])
    target.mkdir(mode=0o700)
    try:
        for archive in archives[:generation]:
            shutil.copyfile(archive, target / archive.name)
        config.write(target / "messages.jsonl", "".join(map(chat.line, history)))
        chat.write(info, [], [])
    except Exception:
        shutil.rmtree(target)
        raise
    return info["id"]


@commands.command("app-state", "Read or edit native app settings over stdin")
async def state(args):
    data = json.load(sys.stdin)
    root = paths.personal(Path.cwd()) if data.get("project") else paths.personal()
    match data.get("action"):
        case "branch-chat":
            return print(json.dumps({"session": branch_chat(data)}))
        case "delete-chats":
            from extensions import chat, session

            ids = data["sessions"]
            if not isinstance(ids, list) or not all(re.fullmatch(r"[a-z0-9]{10}", uid) for uid in ids):
                raise ValueError("Invalid chat ID")
            with config.locked():
                if (paths.HOME / "chats").is_symlink():
                    raise ValueError("Unexpected chat directory link")
                for uid in ids:
                    if session.probe(session.file(uid)) or chat.folder(uid).is_symlink():
                        raise ValueError(f"Cannot delete chat {uid}")
                for uid in ids:
                    folder = chat.folder(uid)
                    if folder.exists():
                        shutil.rmtree(folder)
        case "codex-models":
            return print(json.dumps(await llm.models(llm.providers()["codex"])))
        case "settings":
            write_settings(root, data)
        case "write":
            if data.get("skill"):
                raise ValueError("Skills are read-only")
            config.write(root / "AGENTS.md", data["text"])
        case "read":
            file = Path(data["file"])
            if file not in context.files():
                raise ValueError("Not an active instruction file")
            return print(json.dumps({"text": file.read_text()}))
        case "trust":
            folder = Path(data["folder"])
            if folder not in paths.projects():
                raise ValueError("Unknown folder")
            paths.set_trust(folder, data["trusted"])
        case _:
            return print(json.dumps(inspect(root)))
    print("{}")
