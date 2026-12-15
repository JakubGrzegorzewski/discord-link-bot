# Bot Discord – skróty do linków

## Komendy
| Komenda | Opis |
|---|---|
| `/link create nazwa url [rola]` | zapisuje link; jeśli podasz rolę, tylko ona (i admini) go pobierze |
| `/link get nazwa` | zwraca link (tylko Ty go widzisz), jeśli masz rolę |
| `/link list` | skróty dostępne dla Ciebie |
| `/link delete nazwa` | usuwa skrót |

`create` i `delete` wymagają uprawnienia **Zarządzaj serwerem**.

## Uruchomienie
1. https://discord.com/developers/applications → New Application → zakładka **Bot** → skopiuj token.
2. Zaproś bota: OAuth2 → URL Generator → scopes `bot` + `applications.commands`
   (uprawnienia nie są potrzebne poza „Use Application Commands").
3. Skopiuj `.env.example` do `.env` i uzupełnij `DISCORD_TOKEN`, `CLIENT_ID` (oraz opcjonalnie `GUILD_ID` – komendy pojawią się wtedy od razu, globalnie do godziny).
4. ```
   npm install
   npm start
   ```
   (Node 22.13+). Komenda rejestruje się automatycznie przy starcie.

Dane trzymane są w bazie SQLite `links.db` obok `index.js` (wbudowany moduł `node:sqlite`, bez dodatkowych paczek).

## Konfiguracja na Discordzie (szczegółowo)
1. https://discord.com/developers/applications → **New Application**.
2. **General Information** → skopiuj **Application ID** → to `CLIENT_ID`.
3. **Bot** → **Reset Token** → skopiuj → to `DISCORD_TOKEN` (nigdy nie wrzucaj go na GitHub). Intenty uprzywilejowane zostaw wyłączone, bot ich nie potrzebuje.
4. **OAuth2 → URL Generator** → scopes: `bot` i `applications.commands` → otwórz wygenerowany link i dodaj bota na serwer.
5. Włącz w Discordzie tryb dewelopera (Ustawienia → Zaawansowane), kliknij prawym na serwer → **Kopiuj ID serwera** → `GUILD_ID` (komendy pojawią się natychmiast).
6. Na serwerze: bot musi widzieć kanał, na którym używasz komend. Upewnij się, że rola z `/link create ... @rola` jest nadana użytkownikom.

## Hosting na Proxmox (kontener LXC)
1. W Proxmoxie: **Create CT** → szablon Debian 12, 1 vCPU, 512 MB RAM, 4 GB dysku, sieć DHCP (wystarczy dostęp do internetu, bot łączy się wychodząco, nie trzeba otwierać portów).
2. W konsoli kontenera:
   ```bash
   apt update && apt install -y curl git ca-certificates
   curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
   apt install -y nodejs
   git clone https://github.com/TWOJ_LOGIN/discord-link-bot.git /opt/discord-link-bot
   cd /opt/discord-link-bot
   npm install --omit=dev
   cp .env.example .env && nano .env      # uzupełnij token i ID
   ```
3. Usługa systemd – plik `/etc/systemd/system/linkbot.service`:
   ```ini
   [Unit]
   Description=Discord link bot
   After=network-online.target
   Wants=network-online.target

   [Service]
   WorkingDirectory=/opt/discord-link-bot
   ExecStart=/usr/bin/node --env-file=/opt/discord-link-bot/.env index.js
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```
   ```bash
   systemctl daemon-reload
   systemctl enable --now linkbot
   journalctl -u linkbot -f      # podgląd logów
   ```
4. Aktualizacja: `cd /opt/discord-link-bot && git pull && npm install --omit=dev && systemctl restart linkbot`.
5. Kopia zapasowa: plik `links.db` (np. snapshot/backup kontenera w Proxmoxie).
