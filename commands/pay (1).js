import { SlashCommandBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import mysql from 'mysql2/promise';

// ============================================================
// НАСТРОЙКИ ПОД ТВОЮ БАЗУ (KayX)
// Таблица users, монеты разделены на две колонки:
//   hand — монеты "в руках" (ими игроки расплачиваются и передают)
//   bank — монеты в банке (трогаем только если поменяешь ниже)
// ============================================================
const TABLE   = 'users';   // таблица с игроками
const ID_COL  = 'user_id'; // колонка с Discord ID
const BAL_COL = 'hand';    // колонка, с которой передаём монеты

export const data = new SlashCommandBuilder()
  .setName('pay')
  .setDescription('Передать свою добычу другому игроку.')
  .addUserOption(option =>
    option.setName('кому')
      .setDescription('Кому передаём монеты')
      .setRequired(true)
  )
  .addIntegerOption(option =>
    option.setName('сумма')
      .setDescription('Сколько монет передать')
      .setRequired(true)
      .setMinValue(1)
  );

export async function execute(interaction, config) {
  const sender = interaction.user;
  const recipient = interaction.options.getUser('кому');
  const amount = interaction.options.getInteger('сумма');
  const moneda = config.casino?.moneda || '🪙';

  if (recipient.bot) {
    return interaction.reply({ content: '🪤 Ботам добычу не передают.', flags: MessageFlags.Ephemeral });
  }
  if (recipient.id === sender.id) {
    return interaction.reply({ content: 'Передавать монеты самому себе — так себе план. 🕸️', flags: MessageFlags.Ephemeral });
  }

  // Подключение к базе: берём любую из секций config.yml
  const dbConfig = config.database || config.mysql || config.db;
  if (!dbConfig) {
    console.error('=== ОШИБКА В КОМАНДЕ pay ===');
    console.error('В config.yml нет секции database / mysql / db — проверь имена секций.');
    return interaction.reply({ content: 'Сеть дрогнула — в config.yml нет секции с настройками базы. Проверь конфиг.', flags: MessageFlags.Ephemeral });
  }

  const db = await mysql.createConnection({
    host: dbConfig.host,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database || dbConfig.name
  });

  try {
    // Проверка баланса отправителя (монеты в руках)
    const [rows] = await db.execute(
      `SELECT ${BAL_COL} AS bal FROM ${TABLE} WHERE ${ID_COL} = ?`,
      [sender.id]
    );
    const balance = rows.length ? Number(rows[0].bal) : 0;

    if (balance < amount) {
      return interaction.reply({ content: `Не хватает монет: у тебя **${balance}** ${moneda} в руках, а нужно **${amount}** ${moneda}.`, flags: MessageFlags.Ephemeral });
    }

    // Транзакция: списать у отправителя и начислить получателю атомарно
    await db.beginTransaction();

    const [upd] = await db.execute(
      `UPDATE ${TABLE} SET ${BAL_COL} = ${BAL_COL} - ? WHERE ${ID_COL} = ?`,
      [amount, sender.id]
    );
    if (upd.affectedRows === 0) {
      throw new Error('Отправитель не найден в таблице ' + TABLE);
    }

    await db.execute(
      `INSERT INTO ${TABLE} (${ID_COL}, ${BAL_COL}) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE ${BAL_COL} = ${BAL_COL} + VALUES(${BAL_COL})`,
      [recipient.id, amount]
    );

    await db.commit();

    const embed = new EmbedBuilder()
      .setTitle('🕸️ Добыча передана')
      .setColor(0xffd700)
      .setDescription(`${sender} передал **${amount}** ${moneda} игроку ${recipient}.`)
      .setFooter({ text: 'Паутина связывает — монеты текут' });
    await interaction.reply({ embeds: [embed] });
  } catch (error) {
    await db.rollback().catch(() => {});
    console.error('=== ОШИБКА В КОМАНДЕ pay ===');
    console.error(error);
    const msg = error?.code === 'ER_BAD_FIELD_ERROR'
      ? 'Сеть дрогнула: колонка не найдена. Проверь имена таблицы и колонок в начале файла pay.js.'
      : 'Сеть дрогнула — перевод не прошёл. Попробуй ещё раз.';
    return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
  } finally {
    await db.end();
  }
}
