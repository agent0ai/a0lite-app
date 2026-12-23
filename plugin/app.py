"""A0 Lite's native host. Keep discovery and config semantics in the CLI."""

import asyncio
import hashlib
import json
import os
import re
import shutil
import sys
from unicodedata import normalize
from contextvars import ContextVar
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from core import VERSION, commands, config, paths, plugins
from core.extensions import after, before, wrap
from extensions import compact, context, llm, skills


@after("extensions.agent.sections")
def native(call):
    call.result["app"] = "You're running in the A0 Lite native app."


# Pipe ends after a single turn. Use the CLI's live steering list for Enter,
# but let the desktop launch queued turns and retain unsent items on failure.
turn_id = None


class Waiting(str):
    """A normal CLI steering message with a desktop identity, even for identical text."""


@before("extensions.agent.turn")
def steering_ready(call):
    from plugins.a0lite.pipe.extensions import pipe

    global turn_id
    if pipe.output:
        turn_id = uuid4().hex
        pipe.write({"steering": turn_id})


@after("extensions.agent.turn", order=-100)
def steering_done(call):
    from extensions import steer

    global turn_id
    turn_id = None
    steer.waiting[:] = [item for item in steer.waiting if not isinstance(item, Waiting)]


@after("extensions.input.echo")
def joined(call):
    from plugins.a0lite.pipe.extensions import pipe

    if call.args and isinstance(item := call.args[0], Waiting):
        pipe.write({"joined": item.uid})


@before("extensions.session.receive")
def receive_steering(call):
    from core import kernel
    from extensions import steer

    data, reply = call.args
    if data.get("type") != "app-steer":
        return
    call.result = None
    if not turn_id or data.get("turn") != turn_id or not kernel.busy():
        return reply(False)
    if data.get("take"):
        ids = set(data["take"])
        if not ids.issubset(item.uid for item in steer.waiting if isinstance(item, Waiting)):
            return reply(False)  # already delivered, never put it back in the editor
        steer.waiting[:] = [item for item in steer.waiting if getattr(item, "uid", None) not in ids]
        if data.get("interrupt"):
            kernel.turn.cancel()
    else:
        for entry in data["add"]:
            item = Waiting(entry["text"])
            item.uid = entry["id"]
            steer.add(item)
    reply(True)


async def steer_request(data):
    from extensions import session

    chat_file(data["session"])  # validate the id before addressing the socket
    try:
        async with asyncio.timeout(5):
            reader, writer = await session.connect(data["session"])
            try:
                writer.write((json.dumps(dict(data, type="app-steer")) + "\n").encode())
                await writer.drain()
                return json.loads(await reader.readline() or b"false") is True
            finally:
                writer.close()
    except OSError:
        return False  # the turn exited before this request arrived


# Pipe suppresses the terminal progress renderer. Forward the same state changes,
# not the contents of the model's reasoning or partial tool arguments.
phase = ""


def progress(text):
    from plugins.a0lite.pipe.extensions import pipe

    global phase
    if pipe.output and text != phase:
        phase = text
        pipe.write({"phase": text})


@wrap("extensions.compact.compact")
async def compacting(call, proceed):
    # The summary is an internal model call, not a reply being written.
    progress("Compacting")
    try:
        return await proceed()
    finally:
        progress("Working")


@after("extensions.agent.state")
def agent_state(call):
    progress(call.args[0] or "Working")


@after("extensions.llm.calling")
def writing_call(call):
    if phase != "Compacting":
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


def chat_file(uid):
    from extensions import chat

    if not re.fullmatch(r"[a-z0-9]{10}", uid):
        raise ValueError("Invalid chat ID")
    folder = chat.folder(uid)
    file = folder / "config.json"
    if folder.parent.is_symlink() or folder.is_symlink() or file.is_symlink():
        raise ValueError("Unexpected chat settings link")
    return file


def model_pair(settings):
    return {key: settings.get(key, "") for key in ("provider", "model")}


def model_settings(settings):
    limits = settings.get("context", {})
    return model_pair(settings) | {"context": {k: limits.get(k, v) for k, v in compact.LIMITS.items()}}


@before("core.kernel.start")
@after("extensions.session.receive")
def remember_model(call):
    from extensions import chat

    if chat.isolated and config.local:
        values = model_settings(config.load())
        local = config.read(config.local / "config.json")
        if all(model_pair(values).values()) and any(local.get(k) != v for k, v in values.items()):
            config.save(values)


def pin_chats(ids, inherit=False):
    # Older Desktop sessions only stored slash overrides. Freeze their previous
    # effective defaults before changing them, without copying provider secrets.
    defaults = config.load()
    with config.locked():
        for uid in ids:
            file = chat_file(uid)
            if not file.parent.is_dir():
                continue
            local = config.read(file)
            values = model_settings(defaults)
            config.merge(values, local)
            if all(model_pair(values).values()):
                if model_pair(local) == model_pair(values) and local.get("context") == values["context"]:
                    continue
                local.update(model_pair(values))
                local["context"] = values["context"]
            elif inherit and ("provider" in local or "model" in local):
                local.pop("provider", None)
                local.pop("model", None)
            else:
                continue
            config.write(file, json.dumps(local, indent=2) + "\n")


def public_url(url):
    if not url:
        return ""
    try:
        parts = urlsplit(url)
        if (parts.scheme in ("http", "https") and parts.hostname and parts.username is None
                and not parts.query and not parts.fragment and not re.search(r"\s", url)):
            return url
    except ValueError:
        pass
    return None


def url_field(provider, root, local):
    if "url" not in provider.ask or provider.api == "codex":
        return {}
    name = provider.name
    default = llm.PRESETS.get(name, {}).get("url", "")
    for file, layer in config.layers.items():
        if file.parent == root or (root == paths.personal() and file.parent != paths.ROOT):
            continue
        default = layer.get("providers", {}).get(name, {}).get("url", default)
    url = local.get("providers", {}).get(name, {}).get("url", "")
    return {"url": public_url(url), "defaultUrl": public_url(default) or ""}


def write_settings(root, data, sessions=None):
    config.local = root
    if data.get("inherit"):
        config.forget("provider")
        config.forget("model")
        for key in compact.LIMITS:
            config.forget("context", key)
        return
    if not data["model"].strip():
        raise ValueError("Enter a model ID.")
    provider = llm.providers()[data["provider"]]
    values = {"provider": provider.name, "model": data["model"].strip()}
    if "limits" in data:
        try:
            limits = {k: compact.tokens(str(data["limits"][k])) for k in compact.LIMITS}
            if not 0 < limits["compact"] < limits["limit"]:
                raise ValueError
        except (KeyError, ValueError, TypeError, OverflowError):
            raise ValueError("Enter positive token counts with compaction below the total limit.") from None
        values["context"] = limits
    if provider.api == "codex":
        if not signed_in():
            raise ValueError("Sign in to ChatGPT first.")
    elif key := data.get("key", "").strip():
        if "\n" in key or "\r" in key:
            raise ValueError("This provider needs a single-line environment key setting.")
        variable = "A0_APP_" + re.sub(r"\W", "_", provider.name).upper() + "_KEY"
        values["providers"] = {provider.name: {"key": "$" + variable}}
    edit_url = "url" in provider.ask and "url" in data and provider.api != "codex"
    if edit_url:
        url = public_url(data["url"].strip())
        if url is None:
            raise ValueError("Enter an HTTP or HTTPS API URL without credentials, query or fragment.")
    if sessions:
        pin_chats(sessions, inherit=True)
    if "providers" in values:
        config.set_env(variable, key)
    if edit_url:
        if url:
            values.setdefault("providers", {provider.name: {}})[provider.name]["url"] = url
        else:
            config.forget("providers", provider.name, "url")
    config.save(values)
    return model_settings(values) if "context" in values else model_pair(values)


def change_settings(root, data):
    composer = data.get("composer")
    target = None
    if composer and (uid := data.get("session")):
        from extensions import session

        target = chat_file(uid)
        if not target.parent.is_dir() or session.probe(session.file(uid)):
            raise ValueError("Chat unavailable or running")
    values = write_settings(root, data, data.get("sessions") if composer else None)
    if composer:
        if target:
            config.local = target.parent
            config.save(values)
        if not all(model_pair(config.read(paths.personal() / "config.json")).values()):
            write_settings(paths.personal(), data)


def signed_in():
    return {"CODEX_ACCESS_TOKEN", "CODEX_REFRESH_TOKEN"} <= config.variables(paths.personal()).keys()


def trust_preview(folder):
    """List names only: never load untrusted project code, settings or instructions."""
    root = folder / ".a0lite"
    groups = {"Instructions": ["AGENTS.md"] if (folder / "AGENTS.md").is_file() else []}
    if root.is_dir() and root != paths.HOME:
        if (root / "AGENTS.md").is_file():
            groups["Instructions"].append(".a0lite/AGENTS.md")
        groups["Extensions"] = sorted(p.name for p in (root / "extensions").glob("[!_]*.py") if p.is_file())
        groups["Plugins"] = sorted(f"{p.parent.name}/{p.name}" for p in (root / "plugins").glob("*/*") if p.is_dir())
        groups["Settings"] = [f".a0lite/{name}" for name in ("config.json", ".env") if (root / name).is_file()]
        if (root / "prompts").is_dir():
            groups["Prompts"] = [".a0lite/prompts"]
    groups["Skills"] = sorted(str(p.parent.relative_to(folder)) for d in (root, folder / ".agents")
                              if d != paths.HOME and d != Path.home() / ".agents"
                              for p in (d / "skills").glob("*/SKILL.md") if p.is_file())
    return {name: items for name, items in groups.items() if items}


def trust_snapshot(folders):
    # Bind choices to exact CLI paths and decisions without round-tripping Unicode paths through WebKit.
    return hashlib.sha256(json.dumps(folders).encode()).hexdigest()


def inspect(root, uid):
    instructions = root / "AGENTS.md"
    settings = config.load()
    if uid:
        config.merge(settings, config.read(chat_file(uid)))
    local = config.read(root / "config.json")
    providers = llm.providers()
    return dict(
        version=VERSION, cwd=str(Path.cwd()), root=str(root),
        model=settings.get("model", ""), provider=settings.get("provider", ""),
        own=model_pair(local),
        limits=model_settings(settings if root != paths.personal() or uid else local)["context"],
        signedIn=signed_in(),
        providers={k: {"title": p.title, "codex": p.api == "codex", **url_field(p, root, local),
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
                  for c in commands.list_commands().values() if c.name not in {"app-state", "app-login", "acp", "pipe", "exit", "redraw", "resume"}],
    )


def branch_chat(data):
    """Keep the CLI conversation up to the selected visible message, including prior tool results."""
    from extensions import chat

    uid = data["session"]
    if data["role"] not in ("user", "assistant"):
        raise ValueError("Invalid branch point")
    source = chat_file(uid).parent
    # Compaction archives earlier generations as messages.1.jsonl, messages.2.jsonl, ...
    archives = sorted((p for p in source.glob("messages.*.jsonl") if p.stem.removeprefix("messages.").isdigit()),
                      key=lambda p: int(p.stem.removeprefix("messages.")))
    text = data["text"]
    if data.get("steered"):
        text = config.prompt("steer").strip().replace("{message}", text)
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
                if message["role"] == data["role"] and content == text:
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
        settings = config.load()
        config.merge(settings, config.read(chat_file(uid)))
        config.write(target / "config.json", json.dumps(model_settings(settings)) + "\n")
    except Exception:
        shutil.rmtree(target)
        raise
    return info["id"]


@commands.command("app-state", "Read or edit native app settings over stdin")
async def state(args):
    data = json.load(sys.stdin)
    root = paths.personal(Path.cwd()) if data.get("project") else paths.personal()
    match data.get("action"):
        case "steer":
            return print(json.dumps(await steer_request(data)))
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
            change_settings(root, data)
        case "pin-chats":
            pin_chats(data["sessions"])
        case "write":
            if data.get("skill"):
                raise ValueError("Skills are read-only")
            config.write(root / "AGENTS.md", data["text"])
        case "read":
            # Webviews and filesystems can spell accented characters differently.
            name = normalize("NFC", data["file"])
            file = next((f for f in context.files() if normalize("NFC", str(f)) == name), None)
            if not file:
                raise ValueError("This instruction file is no longer active. Go back to refresh the list.")
            return print(json.dumps({"text": file.read_text(encoding="utf-8-sig")}))
        case "project-preview" | "trust":
            projects = paths.projects()
            folders = [dict(path=str(d), trusted=paths.trust(d), groups=trust_preview(d)) for d in projects]
            snapshot = trust_snapshot(folders)
            if data["action"] == "project-preview":
                return print(json.dumps(dict(cwd=str(Path.cwd()), folders=folders, snapshot=snapshot)))
            choices = data["choices"]
            if (data["snapshot"] != snapshot or not isinstance(choices, list) or len(choices) != len(projects)
                    or not all(isinstance(choice, bool) for choice in choices)):
                raise ValueError("Folder trust changed. Review the folders again.")
            for folder, choice in zip(projects, choices):
                if paths.trust(folder) is not choice:
                    paths.set_trust(folder, choice)
        case _:
            return print(json.dumps(inspect(root, data.get("session"))))
    print("{}")
