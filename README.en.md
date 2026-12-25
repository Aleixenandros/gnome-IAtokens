# IA Tokens

[Español](README.md) · **English**

How much of your AI plan limits you have used, in the GNOME top bar.

<p align="center">
  <img src="screenshots/menu-dark-en.png" width="260" alt="Menu with the limits of each plan, dark theme">
  <img src="screenshots/menu-light-en.png" width="260" alt="The same menu with the light theme">
  <img src="screenshots/prefs-en.png" width="300" alt="Preferences window">
</p>

- **Claude Code, Codex and Antigravity**: every limit of your plan (5 hours,
  weekly, per model) with its percentage and when it renews.
- **One bar per plan** in the top bar, with its most used limit. It turns
  orange when the limit is close and red when it runs out.
- **Pace mark**: a line on each bar shows how much of the period has passed.
  If the bar goes past it, at that rate the limit will run out before it
  renews.
- **Notifications** when a limit is close, when it is reached and when it is
  available again.
- **DeepSeek balance**, if you add an API key.

Works with **GNOME Shell 51**.

## Install

### From a release

1. Download `ia-tokens@aleixenandros.github.com.shell-extension.zip` from the
   [latest release](https://github.com/Aleixenandros/gnome-IAtokens/releases/latest).
2. Install it:

   ```sh
   gnome-extensions install --force ia-tokens@aleixenandros.github.com.shell-extension.zip
   ```

3. Log out, log back in and turn it on:

   ```sh
   gnome-extensions enable ia-tokens@aleixenandros.github.com
   ```

### From the source code

```sh
git clone https://github.com/Aleixenandros/gnome-IAtokens.git
cd gnome-IAtokens
./build.sh install -e
```

Then log out and back in. `./build.sh help` lists the other commands.

### First use

There is nothing to set up: it shows the plans of the tools you have
installed (`claude`, `codex`, `agy`) and signed in to.

## Where the figures come from

| Service | Source |
| --- | --- |
| Claude | the request that `/usage` makes in Claude Code |
| Codex | `account/rateLimits/read` from `codex app-server` |
| Antigravity | `agy usage --json` |
| DeepSeek | `api.deepseek.com/user/balance` |

- The extension does not read the credentials of those tools: it asks the
  tools. The requests do not use any tokens.
- The DeepSeek key is saved in the GNOME keyring.
- The Claude Code and Codex requests are not a stable API: a new version of
  those tools could change them.

Spending on the OpenAI, Anthropic and Gemini APIs is not shown. Their
regular keys do not give access to it.

## Development

```sh
gjs -m tests/providers.js          # with sample answers
gjs -m tests/providers.js --live   # also with your tools
./build.sh pot                     # after changing texts
```

`lib/providers.js`, `lib/process.js` and `lib/secrets.js` are also used
outside the shell: do not import anything from GNOME Shell in them.

Be careful when testing on a separate D-Bus session (`dbus-run-session`):
without a keyring, `agy` remembers it for an hour and looks signed out
everywhere. Use a fake `agy` there.

## License

Apache-2.0. See [LICENSE](LICENSE).
