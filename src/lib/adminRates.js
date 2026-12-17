// Text for /admin/rates, kept out of the page so it can be tested.

/**
 * The text of the "Checked, nothing changed" confirmation. It names the
 * count, because re-dating 343 rates is a claim about 343 stores.
 */
export function reconfirmMessage(count, label) {
  return (
    `This marks ${count} ${label} rate${count === 1 ? '' : 's'} as checked today. ` +
    `Only do this if you looked at all of them.\n\n` +
    `No number changes; every user will see these figures as checked today.`
  );
}
