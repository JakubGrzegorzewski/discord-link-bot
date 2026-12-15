const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  REST,
  Routes,
} = require('discord.js');

// ---------- SQLite (wbudowany moduł node:sqlite, bez dodatkowych paczek) ----------
const db = new DatabaseSync(path.join(__dirname, 'links.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS links (
    guild_id   TEXT NOT NULL,
    name       TEXT NOT NULL,
    url        TEXT NOT NULL,
    role_id    TEXT,
    created_by TEXT NOT NULL,
    PRIMARY KEY (guild_id, name)
  );
`);

const q = {
  get: db.prepare('SELECT name, url, role_id AS roleId FROM links WHERE guild_id = ? AND name = ?'),
  all: db.prepare('SELECT name, url, role_id AS roleId FROM links WHERE guild_id = ? ORDER BY name'),
  upsert: db.prepare(
    `INSERT INTO links (guild_id, name, url, role_id, created_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (guild_id, name) DO UPDATE SET url = excluded.url, role_id = excluded.role_id, created_by = excluded.created_by`,
  ),
  del: db.prepare('DELETE FROM links WHERE guild_id = ? AND name = ?'),
};

// ---------- definicja komendy ----------
const command = new SlashCommandBuilder()
  .setName('link')
  .setDescription('Skróty do linków dostępne dla wybranych ról')
  .setDMPermission(false)
  .addSubcommand((s) =>
    s
      .setName('create')
      .setDescription('Zapisz link pod skrótem')
      .addStringOption((o) =>
        o.setName('nazwa').setDescription('Nazwa skrótu, np. regulamin').setRequired(true).setMaxLength(32),
      )
      .addStringOption((o) =>
        o.setName('url').setDescription('Adres https://...').setRequired(true).setMaxLength(1000),
      )
      .addRoleOption((o) =>
        o.setName('rola').setDescription('Rola, która może pobrać link (puste = wszyscy)'),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName('get')
      .setDescription('Pobierz zapisany link')
      .addStringOption((o) =>
        o.setName('nazwa').setDescription('Nazwa skrótu').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName('delete')
      .setDescription('Usuń skrót')
      .addStringOption((o) =>
        o.setName('nazwa').setDescription('Nazwa skrótu').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((s) => s.setName('list').setDescription('Lista skrótów dostępnych dla Ciebie'));

// Domyślnie tworzyć/usuwać może ktoś z uprawnieniem "Zarządzaj serwerem"
// (admin serwera może to zmienić w Ustawienia → Integracje).
command.setDefaultMemberPermissions(null);

const MANAGE = PermissionFlagsBits.ManageGuild;

function normalizeName(name) {
  return name.trim().toLowerCase().replace(/\s+/g, '-');
}

function canAccess(member, entry) {
  if (!entry.roleId) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  return member.roles.cache.has(entry.roleId);
}

function reply(interaction, content) {
  return interaction.reply({
    content,
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

// ---------- klient ----------
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async (c) => {
  const rest = new REST().setToken(process.env.DISCORD_TOKEN);
  const body = [command.toJSON()];
  const route = process.env.GUILD_ID
    ? Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID)
    : Routes.applicationCommands(process.env.CLIENT_ID);
  await rest.put(route, { body });
  console.log(`Zalogowano jako ${c.user.tag}, komenda /link zarejestrowana.`);
});

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isAutocomplete() && interaction.commandName === 'link') {
      const typed = interaction.options.getFocused().toLowerCase();
      const sub = interaction.options.getSubcommand();
      const isManager = interaction.memberPermissions.has(MANAGE);
      const names = q.all
        .all(interaction.guildId)
        .filter((e) => (sub === 'delete' ? isManager : canAccess(interaction.member, e)))
        .map((e) => e.name)
        .filter((n) => n.includes(typed))
        .slice(0, 25);
      return interaction.respond(names.map((n) => ({ name: n, value: n })));
    }

    if (!interaction.isChatInputCommand() || interaction.commandName !== 'link') return;

    const sub = interaction.options.getSubcommand();
    const gid = interaction.guildId;

    if (sub === 'create') {
      if (!interaction.memberPermissions.has(MANAGE)) {
        return reply(interaction, '❌ Potrzebujesz uprawnienia **Zarządzaj serwerem**, aby tworzyć skróty.');
      }
      const name = normalizeName(interaction.options.getString('nazwa', true));
      const rawUrl = interaction.options.getString('url', true).trim();
      const role = interaction.options.getRole('rola');

      if (!/^[a-z0-9ąćęłńóśźż_-]{1,32}$/.test(name)) {
        return reply(interaction, '❌ Nazwa może zawierać tylko litery, cyfry, `-` i `_`.');
      }
      let url;
      try {
        url = new URL(rawUrl);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
      } catch {
        return reply(interaction, '❌ Podaj poprawny adres zaczynający się od `http://` lub `https://`.');
      }
      const existed = !!q.get.get(gid, name);
      q.upsert.run(gid, name, url.href, role?.id ?? null, interaction.user.id);
      return reply(
        interaction,
        `✅ ${existed ? 'Zaktualizowano' : 'Zapisano'} skrót \`${name}\` → ${url.href}\n` +
          `Dostęp: ${role ? `<@&${role.id}>` : 'wszyscy'}`,
      );
    }

    if (sub === 'get') {
      const name = normalizeName(interaction.options.getString('nazwa', true));
      const entry = q.get.get(gid, name);
      // ta sama odpowiedź dla "brak" i "brak dostępu", żeby nie ujawniać istnienia skrótów
      if (!entry || !canAccess(interaction.member, entry)) {
        return reply(interaction, '❌ Nie ma takiego skrótu albo nie masz do niego dostępu.');
      }
      return reply(interaction, `🔗 **${name}**: ${entry.url}`);
    }

    if (sub === 'delete') {
      if (!interaction.memberPermissions.has(MANAGE)) {
        return reply(interaction, '❌ Potrzebujesz uprawnienia **Zarządzaj serwerem**, aby usuwać skróty.');
      }
      const name = normalizeName(interaction.options.getString('nazwa', true));
      if (!q.del.run(gid, name).changes) return reply(interaction, '❌ Nie ma takiego skrótu.');
      return reply(interaction, `🗑️ Usunięto skrót \`${name}\`.`);
    }

    if (sub === 'list') {
      const visible = q.all.all(gid).filter((e) => canAccess(interaction.member, e));
      if (!visible.length) return reply(interaction, 'Brak dostępnych skrótów.');
      return reply(interaction, '**Twoje skróty:**\n' + visible.map((e) => `• \`${e.name}\``).join('\n'));
    }
  } catch (err) {
    console.error(err);
    const msg = '❌ Wystąpił błąd.';
    if (interaction.isRepliable()) {
      if (interaction.replied || interaction.deferred) interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral });
      else interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
