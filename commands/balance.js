import {  SlashCommandBuilder, EmbedBuilder , MessageFlags } from 'discord.js';
import { getUserBalances, addUserIfNotExists } from '../db.js';
import { checkJailStatus } from '../util/jailSystem.js';
import { logGamblingCommand } from '../util/selectiveLogging.js';

export const data = new SlashCommandBuilder()
  .setName('balance')
  .setDescription('Показать свой баланс или баланс другого игрока.')
  .addUserOption(option =>
    option.setName('user')
      .setDescription('Игрок для проверки баланса (необязательно — оставь пустым для своего баланса)')
      .setRequired(false)
  );

export async function execute(interaction, config) {
  const targetUser = interaction.options.getUser('user') || interaction.user;
  const userId = targetUser.id;
  const isOwnBalance = targetUser.id === interaction.user.id;

  if (isOwnBalance && !(await checkJailStatus(interaction.user.id, interaction, config))) {
    return;
  }

  await addUserIfNotExists(userId);
  const balances = await getUserBalances(userId);
  const moneda = config?.casino?.moneda || '💰';

  const embed = new EmbedBuilder()
    .setColor(0x4b0082)
    .setThumbnail(targetUser.displayAvatarURL());

  if (isOwnBalance) {
    embed
      .setTitle('🕷️ Паутина баланса')
      .setDescription(`Привет, ${targetUser.username}. Добыча подсчитана.\n\n🕸️ Добыча: ${balances.hand.toLocaleString()} ${moneda}`);
  } else {
    embed
      .setTitle(`🕸️ Паутина ${targetUser.username}`)
      .setDescription(`🕸️ Добыча: ${balances.hand.toLocaleString()} ${moneda}`);
  }

  embed
    .setFooter({
      text: isOwnBalance
        ? 'Сеть сплетена • Casino Bot'
        : `Запрошено ${interaction.user.username} • Casino Bot`,
      iconURL: targetUser.displayAvatarURL()
    })
    .setTimestamp();

  await logGamblingCommand(interaction.user, 'balance', {
    target_user: targetUser.username,
    is_own_balance: isOwnBalance,
    hand_balance: balances.hand
  });

  return interaction.reply({ embeds: [embed] });
}