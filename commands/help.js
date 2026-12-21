import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';

export const data = new SlashCommandBuilder()
  .setName('help')
  .setDescription('Показать список команд');

export async function execute(interaction, config) {
  const embed = new EmbedBuilder()
    .setTitle('🎰 Casino Bot — Команды')
    .setColor(0xf39c12)
    .setDescription('**Самое главное:**')
    .addFields([
      {
        name: '💰 Деньги',
        value: '`/balance` — баланс\n`/daily` — ежедневная награда\n`/weekly` — недельная награда',
        inline: true
      },
      {
        name: '🎮 Игры',
        value: '`/blackjack` — блэкджек\n`/roulette` — рулетка\n`/coinflip` — монетка',
        inline: true
      },
      {
        name: '🎲 Ещё игры',
        value: '`/dice` — кости\n`/slots` — слоты\n`/shop` — магазин',
        inline: true
      },
      {
        name: '📈 Прочее',
        value: '`/leaderboard` — топ игроков',
        inline: false
      }
    ])
    .setFooter({ text: 'Полный список — начни печатать / в чате' })
    .setTimestamp();

  await interaction.reply({ embeds: [embed] });
}