const { withDangerousMod } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

/**
 * navigationBarTranslucent Modal은 RN Theme.FullScreenDialog로 뜨는데, 이 테마에 부모가 없어
 * enforceNavigationBarContrast 기본값(true)이 적용된다. 그러면 Android 3버튼 내비게이션 바에 시스템이
 * 반투명 바탕을 깔아 Dim이 내비게이션 바를 덮지 못한다(BUG-199).
 * 이 속성은 API 29부터 있어 values-v29에 같은 이름의 테마를 RN 항목 그대로 다시 정의하고 이것만 끈다.
 * navigationBarTranslucent Modal은 모두 Dim을 깔아서 바탕 없이 그려도 버튼이 보인다.
 */
const THEME = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="Theme.FullScreenDialog">
    <item name="android:windowNoTitle">true</item>
    <item name="android:windowIsFloating">false</item>
    <item name="android:windowBackground">@android:color/transparent</item>
    <item name="android:windowDrawsSystemBarBackgrounds">true</item>
    <item name="android:statusBarColor">@android:color/transparent</item>
    <item name="android:enforceNavigationBarContrast">false</item>
  </style>
</resources>
`;

module.exports = function withModalNavigationBarContrast(config) {
  return withDangerousMod(config, [
    "android",
    (config) => {
      const dir = path.join(config.modRequest.platformProjectRoot, "app/src/main/res/values-v29");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "rn_modal_theme.xml"), THEME);
      return config;
    },
  ]);
};
