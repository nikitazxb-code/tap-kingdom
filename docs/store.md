# Материалы для публикации

Картинки лежат в `store/` (в сборку не попадают). Пересъёмка: dev-сервер «capture» из `.claude/launch.json`, загрузить красивый город (`node tools/dump-save.mjs 15` даёт сохранение на ратуше 15), в консоли страницы — `const c = await import('/tools/capture.ts'); await c.all();`.

| Файл | Размер | Назначение |
|---|---|---|
| `icon.svg`, `icon-512.png`, `icon-1024.png` | 512², 1024² | иконка игры (`public/favicon.svg` — копия) |
| `cover-{ru,en}-1920x1080.png` | 16:9 | обложка с названием |
| `cover-{ru,en}-800x1200.png` | 2:3 | вертикальная обложка |
| `screen-1920x1080.png`, `screen-close-1920x1080.png` | 16:9 | скриншоты (город целиком и крупно) |
| `screen-1080x1920.png` | 9:16 | вертикальный скриншот |

Скриншоты — сцена без HUD. Точные размеры обложек у каждой площадки сверить в её кабинете перед загрузкой (требования меняются); при необходимости добавить размер в `tools/capture.ts`.

## Название

- RU: **Королевство в тапах**
- EN: **Tap Kingdom**

## Короткое описание

**RU:** Тапай по ратуше, строй дома и фермы и вырасти деревушку в замковый город, а потом отправь поселенцев основать новое королевство.

**EN:** Tap the town hall, build homes and farms, grow a hamlet into a castle city — then send settlers to found a new kingdom.

## Полное описание

**RU:**

Маленькая деревня в зелёной долине ждёт своего правителя. Тапай по ратуше — в казну потекут монеты. Строй дома, фермы, лесопилки, рынки, шахты, кузницы, таверны, часовни и башни стражи. Каждое здание растёт через четыре эпохи: дерево, камень, город и замок.

Королевство живёт своей жизнью. Жители ходят по улицам, а ночью расходятся по домам. В окнах зажигается свет. Весна, лето, осень и зима сменяют друг друга, и у каждого сезона свои бонусы и трудности. В город заезжают торговые караваны и бродячие менестрели, а иногда и золотой гонец — успей его поймать!

Когда город станет замком, отправь поселенцев в новые земли: Тёмный лес, Горную гряду, Побережье, Болотные края и Северные земли. Каждое новое королевство приносит Славу, которая ускоряет всё последующее, а старые города платят дань.

- Простое управление одним пальцем, подходит для телефона и компьютера
- 9 зданий и 4 эпохи внешнего вида
- Смена дня и ночи, 4 сезона с бонусами
- 6 королевств с разными особенностями
- Доход, пока тебя нет
- Ежедневные награды и 20 достижений
- Русский и английский язык

**EN:**

A tiny village in a green valley is waiting for its ruler. Tap the town hall to fill the treasury, then build houses, farms, sawmills, markets, mines, smithies, taverns, chapels and watchtowers. Every building grows through four eras — wood, stone, town and castle.

Your kingdom has a life of its own: villagers stroll the streets and head home at night, windows light up after dark, and spring, summer, autumn and winter each bring their own boons and hardships. Merchant caravans and wandering minstrels drop by — and sometimes a golden courier. Catch him before he rides off!

Once your town becomes a castle, send settlers to new lands: the Dark Forest, Mountain Ridge, the Coast, the Marshlands and the Northern Lands. Each new kingdom earns Renown that speeds up everything after it, and your old towns keep paying tribute.

- Simple one-finger controls on phone and desktop
- 9 buildings, 4 visual eras
- Day and night cycle, 4 seasons with bonuses
- 6 kingdoms, each with its own twist
- Earn while you're away
- Daily rewards and 20 achievements
- English and Russian

## Теги

**RU:** кликер, idle, стратегия, градостроитель, средневековье, королевство, замок, казуальная, тапалка, для одного игрока

**EN:** clicker, idle, incremental, city builder, medieval, kingdom, castle, casual, tap, singleplayer

## Рейтинг

Рейтинг выставляет площадка по анкете. По содержанию: мультяшное Средневековье, без насилия, крови и азартных механик (в рамках PEGI 12 из ТЗ). Внутриигровых покупок нет; реклама — только через SDK площадки, награды за рекламу — по желанию игрока.

## Ручные проверки на площадках (перед отправкой)

- **YouTube Playables:** Playables SDK Test Suite; адрес SDK `https://www.youtube.com/game_api/v1` (сверить с актуальной документацией); `firstFrameReady → gameReady`; облачное сохранение (`loadData/saveData`); пауза/возврат и выключение звука из оболочки YouTube; нет рекламных кнопок.
- **CrazyGames:** QA-инструмент в Developer Portal; включить Data-модуль при сабмите; `midgame` и `rewarded`, ошибка рекламы и адблок (награды нет, игра не зависает); `muteAudio` из настроек площадки.
- **Poki:** инспектор Poki for Developers; `commercialBreak`/`rewardedBreak`, звук и ввод на время рекламы.
- **Playgama:** Developer Console + Bridge; `playgama-bridge-config.json` в корне; `bridge.storage`; состояния рекламы; пауза и звук от платформы.
- **Везде:** звук на реальном телефоне (на слух: громкость, музыка ночью тише), FPS на слабом устройстве — «Авто» должна понизить детализацию.
