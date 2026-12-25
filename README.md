# IA Tokens

**Español** · [English](README.en.md)

Cuánto has gastado de los límites de tus planes de IA, en la barra superior
de GNOME.

<p align="center">
  <img src="screenshots/menu-dark-es.png" width="260" alt="Menú con los límites de cada plan, tema oscuro">
  <img src="screenshots/menu-light-es.png" width="260" alt="El mismo menú con el tema claro">
  <img src="screenshots/prefs-es.png" width="300" alt="Ventana de preferencias">
</p>

- **Claude Code, Codex y Antigravity**: cada límite de tu plan (5 horas,
  semanal, por modelo) con su porcentaje y cuándo se renueva.
- **Una barra por plan** en la barra superior, con su límite más usado. Se
  pone naranja cuando está cerca y roja cuando se agota.
- **Marca de ritmo**: una línea en cada barra indica cuánto ha pasado del
  periodo. Si la barra la supera, a ese ritmo el límite se agotará antes de
  renovarse.
- **Avisos** cuando un límite está cerca, cuando se agota y cuando vuelve a
  estar disponible.
- **Saldo de DeepSeek**, si añades una clave API.

Compatible con **GNOME Shell 51**.

## Instalación

### Desde una versión publicada

1. Descarga `ia-tokens@aleixenandros.github.com.shell-extension.zip` de la
   [última versión](https://github.com/Aleixenandros/gnome-IAtokens/releases/latest).
2. Instálala:

   ```sh
   gnome-extensions install --force ia-tokens@aleixenandros.github.com.shell-extension.zip
   ```

3. Cierra sesión, vuelve a entrar y actívala:

   ```sh
   gnome-extensions enable ia-tokens@aleixenandros.github.com
   ```

### Desde el código

```sh
git clone https://github.com/Aleixenandros/gnome-IAtokens.git
cd gnome-IAtokens
./build.sh install -e
```

Después, cierra sesión y vuelve a entrar. `./build.sh help` muestra el resto
de órdenes.

### Primer uso

No hay que configurar nada: aparecen los planes de las herramientas que
tengas instaladas (`claude`, `codex`, `agy`) y con la sesión iniciada.

## De dónde salen los datos

| Servicio | Fuente |
| --- | --- |
| Claude | la petición que hace `/usage` en Claude Code |
| Codex | `account/rateLimits/read` de `codex app-server` |
| Antigravity | `agy usage --json` |
| DeepSeek | `api.deepseek.com/user/balance` |

- La extensión no lee las credenciales de esas herramientas: les pregunta a
  ellas. Las consultas no gastan tokens.
- La clave de DeepSeek se guarda en el depósito de claves de GNOME.
- Las peticiones de Claude Code y Codex no son una API estable: una versión
  nueva de esas herramientas podría cambiarlas.

No se muestra el gasto de las API de OpenAI, Anthropic ni Gemini. Sus claves
normales no permiten consultarlo.

## Desarrollo

```
extension.js        une las piezas
prefs.js            ventana de preferencias (libadwaita)
lib/providers.js    qué se pide a cada servicio y cómo se lee la respuesta
lib/process.js      ejecuta las herramientas sin bloquear la shell
lib/monitor.js      cada cuánto se pregunta y el último dato de cada servicio
lib/indicator.js    barra superior y menú
lib/meter.js        dibujo de las barras
lib/notifier.js     avisos
lib/format.js       cifras y horas como texto
lib/secrets.js      clave de DeepSeek en el depósito
tests/providers.js  pruebas
```

```sh
gjs -m tests/providers.js          # con respuestas de ejemplo
gjs -m tests/providers.js --live   # también con tus herramientas
./build.sh pot                     # tras cambiar textos
```

`providers.js`, `process.js` y `secrets.js` se usan también fuera de la
shell: no importes en ellos nada de GNOME Shell.

Cuidado al probar en un bus D-Bus aislado (`dbus-run-session`): sin depósito
de claves, `agy` lo recuerda durante una hora y parece que se ha cerrado la
sesión también fuera. Usa ahí un `agy` simulado.

## Licencia

Apache-2.0. Consulta el archivo [LICENSE](LICENSE).
