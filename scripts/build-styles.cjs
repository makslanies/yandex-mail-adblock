// Генерирует src/styles.css из src/selectors.js, чтобы CSS, который
// внедряется до загрузки DOM, совпадал с правилами content.js.
// node scripts/build-styles.cjs          записать src/styles.css
// node scripts/build-styles.cjs --check  проверить, что файл актуален
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const S = require('../src/selectors.js');

const target = resolve(__dirname, '../src/styles.css');
const early = ':root:not([data-ymab-mode="off"], [data-ymab-mode="debug"])';
const list = (selectors, indent = '    ') => selectors.map(selector => indent + selector).join(',\n');
const guard = list(S.protectedList, '      ');

function build() {
  return `/* Сгенерировано scripts/build-styles.cjs из src/selectors.js. Не редактируйте
   вручную: измените selectors.js и запустите npm run build:styles. CSS внедряется
   до DOM, поэтому реклама скрывается раньше, чем отработает content.js. */

/* Почта и Формы: не трогаем рабочий интерфейс, его предков и потомков. */
${early}
  :is(
${list([`${S.carousel}:not(:empty)`, ...S.mailPlacements, ...S.formsPlacements])}
  ):not(:is(
${guard}
  ), :is(
${guard}
  ) *, :has(:is(
${guard}
  ))),
/* Диск. */
${early}
  :is(
${list(S.diskPlacements)}
  ),
/* ya.ru скрывается только после чтения настройки «Убирать рекламу на ya.ru». */
:root[data-ymab-mode="on"]
  :is(
${list(S.homePlacements)}
  ),
/* Погода. */
${early}
  :is(
${list(S.weatherPlacements)}
  ),
/* Переводчик. */
${early}
  :is(
${list(S.translatePlacements)}
  ),
:root[data-ymab-mode="on"] [data-ymab-ad] {
  display: none !important;
}

:root[data-ymab-mode="debug"] [data-ymab-ad] {
  outline: 2px solid #ff3030 !important;
  outline-offset: -2px !important;
}

[data-ymab-pick-hover] {
  outline: 3px solid #e23650 !important;
  outline-offset: -3px !important;
  cursor: crosshair !important;
}
`;
}

const css = build();
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== css) {
    console.error('src/styles.css устарел. Запустите npm run build:styles.');
    process.exit(1);
  }
} else {
  writeFileSync(target, css);
  console.log(target);
}
