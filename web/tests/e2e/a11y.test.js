// Accessibility of every section, page, sheet, dialog and menu: names and contrast.
import { test } from 'node:test';
import { PHONE, TABLET, everywhere, faint, unnamed, useBrowser } from './a11y.kit.mjs';

useBrowser();

for (const size of [PHONE, TABLET]) {
  test(`every control has a name, ${size.name}`, async () => {
    await everywhere(size, {}, unnamed);
  });

  for (const colorScheme of ['light', 'dark']) {
    test(`texts and marks stand out from what is painted under them, ${size.name} ${colorScheme}`, async () => {
      await everywhere(size, { colorScheme }, faint);
    });
  }
}
