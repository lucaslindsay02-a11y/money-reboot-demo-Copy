// Repeatable native builds from locked Capacitor templates. Keep signing local.
import { existsSync } from 'node:fs';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
const cap = (...args) => execFileSync('node_modules/.bin/cap', args, { stdio: 'inherit' });
for (const os of ['android', 'ios']) if (!existsSync(os)) cap('add', os);
cap('sync');
async function change(path, from, to) {
  const file = await readFile(path, 'utf8');
  if (file.includes(to)) return;
  if (!file.includes(from)) throw Error('Unexpected native template ' + path);
  await writeFile(path, file.replace(from, to));
}
const a = 'android/app/src/main/',
  i = 'ios/App/App/';
await change(
  a + 'AndroidManifest.xml',
  'android:allowBackup="true"',
  'android:allowBackup="false" android:usesCleartextTraffic="false"'
);
// The weekly check-in is approximate and never needs special alarm access.
await change(
  a + 'AndroidManifest.xml',
  '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
  '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" tools:node="remove" />'
);
await change(
  a + 'java/com/mymoneyreboot/app/MainActivity.java',
  'extends BridgeActivity {}',
  `extends BridgeActivity {
 @Override
 public void onCreate(android.os.Bundle savedInstanceState) {
   super.onCreate(savedInstanceState);
   if (android.os.Build.VERSION.SDK_INT >= 33) {
     setRecentsScreenshotEnabled(false);
   } else {
     getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
   }
 }
}`
);
await change(
  i + 'SceneDelegate.swift',
  '    var window: UIWindow?',
  `    var window: UIWindow?
    private var cover: UIView?

    func sceneWillResignActive(_ scene: UIScene) {
        guard let window = window, cover == nil else { return }
        let screen = UIView(frame: window.bounds)
        screen.backgroundColor = UIColor(red: 0.03, green: 0.08, blue: 0.06, alpha: 1)
        screen.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(screen)
        cover = screen
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        cover?.removeFromSuperview()
        cover = nil
    }`
);
// Original compact MR glyph for the square and adaptive launcher masks.
function glyph(size, scale, transparent = false) {
  const inset = (1000 - scale * 1000) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000">
 <defs><linearGradient id="emerald" x2="1" y2="1"><stop stop-color="#a8ffdf"/><stop offset="1" stop-color="#16dc83"/></linearGradient></defs>
 ${transparent ? '' : '<rect width="1000" height="1000" fill="#08261e"/>'}
 <g transform="translate(${inset} ${inset}) scale(${scale})" fill="url(#emerald)">
 <path d="M34 795V260Q34 206 90 206H135L349 376L528 206H756A208 208 0 0 1 886 577L987 795H813L667 544L752 488C842 430 808 346 737 346H583L354 570L179 436V654Z"/>
 <path d="M119 795L271 645H412L551 506L480 435H741L710 688L649 625L486 795Z"/>
 </g></svg>`;
  return sharp(Buffer.from(svg));
}
const icon = glyph(1024, 0.755).removeAlpha();
await icon.png().toFile(i + 'Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
for (const file of await readdir(i + 'Assets.xcassets/Splash.imageset')) {
  if (file.endsWith('.png'))
    await glyph(2732, 0.22)
      .png()
      .toFile(i + 'Assets.xcassets/Splash.imageset/' + file);
}
await change(a + 'res/values/ic_launcher_background.xml', '#FFFFFF', '#08261E');
for (const [name, ratio] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const base = a + 'res/mipmap-' + name + '/ic_launcher';
  await glyph(108 * ratio, 0.56, true)
    .png()
    .toFile(base + '_foreground.png');
  for (const ext of ['.png', '_round.png'])
    await glyph(48 * ratio, 0.69)
      .png()
      .toFile(base + ext);
}
for (const dir of await readdir(a + 'res')) {
  const splash = a + 'res/' + dir + '/splash.png';
  if (!existsSync(splash)) continue;
  const { width, height } = await sharp(splash).metadata();
  const side = Math.round(Math.min(width, height) * 0.34);
  await sharp({ create: { width, height, channels: 3, background: '#08261e' } })
    .composite([{ input: await glyph(side, 0.9, true).png().toBuffer() }])
    .png()
    .toFile(splash);
}
