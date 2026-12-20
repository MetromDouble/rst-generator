import { t, type Lang } from "./i18n";

const hardwareFieldKeys: Record<string, string> = {
  threadLength: "field.hardware.threadLength",
  nutLength: "field.hardware.nutLength",
  nutOuterDiameter: "field.hardware.nutOuterDiameter",
  screwShaftDiameter: "field.hardware.screwShaftDiameter",
  screwShaftLength: "field.hardware.screwShaftLength",
  rollerJournalDiameter: "field.hardware.rollerJournalDiameter",
  rollerJournalLength: "field.hardware.rollerJournalLength",
  gearFaceWidth: "field.hardware.gearFaceWidth",
  ringGearModule: "field.hardware.ringGearModule",
  rollerGearTeeth: "field.hardware.rollerGearTeeth",
  ringBoreClearance: "field.hardware.ringBoreClearance",
  gearInboardGap: "field.hardware.gearInboardGap",
  gearPressureAngle: "field.hardware.gearPressureAngle",
  gearBacklash: "field.hardware.gearBacklash",
  gearClearance: "field.hardware.gearClearance",
  carrierThickness: "field.hardware.carrierThickness",
  carrierGap: "field.hardware.carrierGap",
  carrierOuterDiameter: "field.hardware.carrierOuterDiameter",
  carrierClearance: "field.hardware.carrierClearance",
};

type Rule = {
  pattern: RegExp;
  render: (...groups: string[]) => string;
};

const fieldLabel = (lang: Lang, name: string) => {
  const key = hardwareFieldKeys[name];
  return key ? t(lang, key) : name;
};

/**
 * The geometry core speaks English like the original Python tool.  This
 * mapper translates the known diagnostics for the Russian UI; unknown
 * messages are shown unchanged rather than hidden.
 */
export const localizeMessage = (message: string, lang: Lang): string => {
  if (lang === "en") return message;
  const rules: Rule[] = [
    {
      pattern:
        /^roller\/screw helix angles differ: ([\d.-]+) deg vs ([\d.-]+) deg \(inverted type needs equal helix angles, opposite hands\)$/,
      render: (a, b) =>
        `Углы подъёма ролика и винта различаются: ${a}° и ${b}° (для перевёрнутой схемы нужны равные углы подъёма и противоположные руки).`,
    },
    {
      pattern:
        /^roller and screw must have opposite hands \(external\/external\)$/,
      render: () =>
        "У ролика и винта должны быть противоположные руки резьбы (внешнее зацепление).",
    },
    {
      pattern: /^nut and roller should have the same hand \(internal mesh\)$/,
      render: () =>
        "У гайки и ролика должны быть одинаковые руки резьбы (внутреннее зацепление).",
    },
    {
      pattern:
        /^roller and screw must have the same axial pitch for this kinematics$/,
      render: () =>
        "Для этой кинематики осевой шаг ролика и винта должен совпадать.",
    },
    {
      pattern:
        /^roller and nut must have the same axial pitch for this kinematics; use the envelope, not a normal-pitch correction, to obtain the nut profile$/,
      render: () =>
        "Для этой кинематики осевой шаг ролика и гайки должен совпадать; профиль гайки получайте огибающей, а не коррекцией нормального шага.",
    },
    {
      pattern:
        /^nut pitch diameter should be screw \+ 2\*roller = ([\d.-]+) mm, got ([\d.-]+) mm$/,
      render: (a, b) =>
        `Расчётный диаметр гайки: d винта + 2·d ролика = ${a} мм, получено ${b} мм.`,
    },
    {
      pattern:
        /^screw-roller and nut-roller center distances differ: ([\d.-]+) vs ([\d.-]+) mm$/,
      render: (a, b) =>
        `Межосевые расстояния винт–ролик и гайка–ролик различаются: ${a} и ${b} мм.`,
    },
    {
      pattern:
        /^roller crest exceeds the nut groove: roller reach ([\d.-]+) mm, nut groove ([\d.-]+) mm$/,
      render: (a, b) =>
        `Вершина ролика превышает впадину гайки: выступ ролика ${a} мм, впадина гайки ${b} мм.`,
    },
    {
      pattern:
        /^screw and roller crests do not reach each other: ([\d.-]+) <= ([\d.-]+) mm$/,
      render: (a, b) =>
        `Вершины винта и ролика не достигают друг друга: ${a} ≤ ${b} мм.`,
    },
    {
      pattern:
        /^screw and roller root circles overlap: ([\d.-]+) >= ([\d.-]+) mm$/,
      render: (a, b) =>
        `Окружности впадин винта и ролика перекрываются: ${a} ≥ ${b} мм.`,
    },
    {
      pattern:
        /^(\d+) rollers requested, but the start difference allows only (\d+) equivalent positions$/,
      render: (a, b) =>
        `Запрошено ${a} роликов, но разность заходов допускает только ${b} эквивалентных положений.`,
    },
    {
      pattern:
        /^gear teeth counts are not integers for module ([\d.-]+): Zs=([\d.-]+), Zr=([\d.-]+)$/,
      render: (m, zs, zr) =>
        `Числа зубьев не целые для модуля ${m}: Z винта = ${zs}, Z ролика = ${zr}.`,
    },
    {
      pattern:
        /^equally spaced rollers do not satisfy the gear assembly condition \(Zs\+Zr\)\/N = \(([\d.-]+)\+([\d.-]+)\)\/(\d+) is not an integer$/,
      render: (zs, zr, n) =>
        `Равномерная установка роликов не удовлетворяет условию сборки шестерён: (Z винта + Z ролика)/N = (${zs} + ${zr})/${n} не целое.`,
    },
    {
      pattern:
        /^screw starts were rounded from the ideal helix-angle ratio; adjust screw diameter or roller starts if the helix-angle check fails$/,
      render: () =>
        "Заходы винта округлены до ближайшего целого по отношению углов подъёма; если проверка углов не проходит, измените диаметр винта или заходы ролика.",
    },
    {
      pattern:
        /^output feed is zero; the nut envelope is not generated for a locked mechanism$/,
      render: () =>
        "Подача равна нулю; огибающая гайки не строится для запертого механизма.",
    },
    {
      pattern:
        /^envelope generation requires the same axial pitch on roller, screw and nut$/,
      render: () =>
        "Для расчёта огибающей осевой шаг ролика, винта и гайки должен совпадать.",
    },
    {
      pattern:
        /^screw shaft is wider than the screw thread root; reduce screwShaftDiameter$/,
      render: () =>
        "Вал винта шире впадины резьбы; уменьшите диаметр вала винта.",
    },
    {
      pattern:
        /^roller journal is wider than the roller thread root; reduce rollerJournalDiameter$/,
      render: () =>
        "Цапфа ролика шире впадины резьбы; уменьшите диаметр цапф ролика.",
    },
    {
      pattern:
        /^nut wall is too thin; increase nutOuterDiameter or reduce the nut clearance$/,
      render: () =>
        "Стенка гайки слишком тонкая; увеличьте наружный диаметр гайки или уменьшите её зазор.",
    },
    {
      pattern: /^screwShaftLength must be at least threadLength$/,
      render: () =>
        "Длина вала винта должна быть не меньше длины резьбы.",
    },
    {
      pattern: /^rollerJournalLength must be at least threadLength$/,
      render: () =>
        "Длина цапф ролика должна быть не меньше длины резьбы.",
    },
    {
      pattern:
        /^nut is too long: it would run into the synchronising gears; shorten nutLength or move the gears out$/,
      render: () =>
        "Гайка слишком длинная и задевает синхронизирующие шестерни; уменьшите длину гайки или отодвиньте шестерни.",
    },
    {
      pattern:
        /^carrier outer diameter is too small for the roller journals; increase carrierOuterDiameter$/,
      render: () =>
        "Наружный диаметр сепаратора слишком мал для цапф роликов; увеличьте его.",
    },
    {
      pattern:
        /^carrier bore and roller holes overlap; reduce carrierClearance or increase center distance$/,
      render: () =>
        "Центральное отверстие и отверстия под ролики сепаратора перекрываются; уменьшите зазор или увеличьте межосевое расстояние.",
    },
    {
      pattern:
        /^screw shaft is too short to pass through the carrier; increase screwShaftLength$/,
      render: () =>
        "Вал винта слишком короткий и не проходит через сепаратор; увеличьте его длину.",
    },
    {
      pattern:
        /^screw shaft is too short for the screw gear; increase screwShaftLength$/,
      render: () =>
        "Вал винта слишком короткий для шестерни винта; увеличьте длину вала.",
    },
    {
      pattern:
        /^roller journals are too short for the synchronising gears; increase rollerJournalLength$/,
      render: () =>
        "Цапфы роликов слишком короткие для шестерён синхронизации; увеличьте длину цапф.",
    },
    {
      pattern:
        /^roller journals are too short to pass through the carrier; increase rollerJournalLength$/,
      render: () =>
        "Цапфы роликов слишком короткие и не проходят через сепаратор; увеличьте их длину.",
    },
    {
      pattern:
        /^gear teeth counts must be integers; adjust the module or pitch diameters$/,
      render: () =>
        "Числа зубьев шестерён должны быть целыми; измените модуль или делительные диаметры.",
    },
    {
      pattern:
        /^gear teeth counts must be at least 6 for the part generator$/,
      render: () =>
        "Число зубьев шестерни должно быть не меньше 6.",
    },
    {
      pattern: /^gear teeth counts must be at most 1000$/,
      render: () => "Число зубьев шестерни должно быть не больше 1000.",
    },
    {
      pattern:
        /^screw shaft is too wide for the screw gear root; reduce screwShaftDiameter or the module$/,
      render: () =>
        "Вал винта шире впадины шестерни винта; уменьшите диаметр вала или модуль.",
    },
    {
      pattern:
        /^screw gears are enabled but the screw gear module is not positive$/,
      render: () =>
        "Шестерни на винте включены, но модуль шестерён на винте не положителен.",
    },
    {
      pattern:
        /^ring gear teeth count must be an integer; adjust ringGearModule$/,
      render: () =>
        "Число зубьев плавающего кольца должно быть целым; измените модуль кольца.",
    },
    {
      pattern:
        /^equally spaced rollers do not satisfy the ring gear assembly condition \(Zring\+Zroller\)\/N is not an integer$/,
      render: () =>
        "Равномерная установка роликов не удовлетворяет условию сборки кольца: (Z кольца + Z ролика)/N не целое.",
    },
    {
      pattern:
        /^floating ring is too narrow for its bore; increase ringGearModule or reduce ringBoreClearance$/,
      render: () =>
        "Плавающее кольцо слишком узкое для своего отверстия; увеличьте модуль кольца или уменьшите зазор.",
    },
    {
      pattern:
        /^synchronising gears do not fit inside the nut; increase nut diameter or reduce the gear module\/teeth$/,
      render: () =>
        "Шестерни синхронизации не помещаются в гайку; увеличьте диаметр гайки или уменьшите модуль/число зубьев.",
    },
    {
      pattern:
        /^carrier does not fit inside the nut; reduce carrierOuterDiameter or increase nut diameter$/,
      render: () =>
        "Сепаратор не помещается в гайку; уменьшите его наружный диаметр или увеличьте диаметр гайки.",
    },
    {
      pattern: /^rollerGearTeeth must be an integer$/,
      render: () => "Число зубьев роликовой шестерни должно быть целым.",
    },
    {
      pattern: /^includeGears must be a boolean$/,
      render: () => "Флаг включения шестерён должен быть логическим значением.",
    },
    {
      pattern: /^includeCarriers must be a boolean$/,
      render: () => "Флаг включения сепараторов должен быть логическим значением.",
    },
    {
      pattern: /^gearScheme must be screw or ring$/,
      render: () => "Схема синхронизации должна быть «плавающее кольцо» или «шестерни на винте».",
    },
    {
      pattern:
        /^roller journal is too wide for the roller gear root; reduce rollerJournalDiameter$/,
      render: () =>
        "Цапфа ролика шире впадины шестерни ролика; уменьшите диаметр цапф.",
    },
    {
      pattern: /^synchronising gears are disabled \(gearModule is zero\)$/,
      render: () => "Синхронизирующие шестерни отключены (модуль равен нулю).",
    },
    {
      pattern: /^(\w+) must be a finite number$/,
      render: (name) =>
        `Для поля «${fieldLabel(lang, name)}» требуется конечное число.`,
    },
    {
      pattern: /^(\w+) must be > 0$/,
      render: (name) =>
        `Значение поля «${fieldLabel(lang, name)}» должно быть больше 0.`,
    },
    {
      pattern: /^(\w+) must be >= 0$/,
      render: (name) =>
        `Значение поля «${fieldLabel(lang, name)}» должно быть не меньше 0.`,
    },
    {
      pattern: /^gearPressureAngle must be between 0 and 35 degrees$/,
      render: () =>
        "Угол профиля зуба должен быть от 0 до 35 градусов.",
    },
    {
      pattern: /^gearClearance must be between 0 and 0\.6$/,
      render: () => "Радиальный зазор зуба должен быть от 0 до 0,6 модуля.",
    },
    {
      pattern: /^gear teeth counts must be integers/,
      render: () =>
        "Числа зубьев шестерён должны быть целыми.",
    },
    {
      pattern: /^envelope: the roller never reaches the ray at z=/,
      render: () =>
        "Огибающая: ролик нигде не пересекает луч при заданном z; проверьте параметры.",
    },
  ];

  for (const rule of rules) {
    const match = message.match(rule.pattern);
    if (match) return rule.render(...match.slice(1));
  }
  return message;
};
