#!/bin/bash
set -euo pipefail
sdk=${1:-iphoneos}
arch=arm64
out=build/Payload/Stride.app
target=arm64-apple-ios16.0
platform=iPhoneOS
if [[ "$sdk" = iphonesimulator ]]; then
  out=build/sim/Stride.app
  arch=$(uname -m)
  target="$arch-apple-ios16.0-simulator"
  platform=iPhoneSimulator
fi
mkdir -p "$out/ui" build/Assets.xcassets/AppIcon.appiconset
cp index.html style.css tools.js app.js workout.js insights.js vault.js monitor.js protocol.js stride.png native/bridge.js "$out/ui/"
cp native/Info.plist "$out/"
plutil -replace CFBundleSupportedPlatforms.0 -string "$platform" "$out/Info.plist"
plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$out/Info.plist"
xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -target "$target" -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" -O native/*.swift -o "$out/Stride" -lsqlite3
# Generate opaque iPhone icons and compile a native asset catalog.
python3 - <<'PY'
import json,subprocess,pathlib
root=pathlib.Path('build/Assets.xcassets')
info=dict(author='xcode',version=1)
(root/'Contents.json').write_text(json.dumps(dict(info=info)))
icons=root/'AppIcon.appiconset'
images=[]
for size,scale in [(20,2),(20,3),(29,2),(29,3),(40,2),(40,3),(60,2),(60,3),(1024,1)]:
    name=f'icon-{size}-{scale}.png'
    px=str(size*scale)
    subprocess.run(['sips','-z',px,px,'stride.png','--out',str(icons/name)],check=True,stdout=subprocess.DEVNULL)
    images.append(dict(filename=name,idiom="iphone" if size<1024 else "ios-marketing",size=f"{size}x{size}",scale=f"{scale}x"))
(icons/'Contents.json').write_text(json.dumps(dict(info=info,images=images)))
PY
xcrun actool --compile "$out" --platform "$sdk" --minimum-deployment-target 16.0 --target-device iphone --app-icon AppIcon --output-partial-info-plist build/icons.plist build/Assets.xcassets
/usr/libexec/PlistBuddy -c 'Merge build/icons.plist' "$out/Info.plist"
plutil -lint "$out/Info.plist"
file "$out/Stride"
if [[ "$sdk" = iphoneos ]]; then
  codesign --remove-signature "$out/Stride" 2>/dev/null || true
  (cd build && zip -qr Stride.ipa Payload && unzip -tq Stride.ipa && shasum -a 256 Stride.ipa)
fi
ext="$out/PlugIns/StrideWidgets.appex"
mkdir -p "$ext"
cp native/widget/Info.plist "$ext/"
plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$ext/Info.plist"
xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -application-extension -target "${target/16.0/16.2}" -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" -O native/StrideSession.swift native/widget/Widgets.swift -o "$ext/StrideWidgets" -Xlinker -rpath -Xlinker @executable_path/../../Frameworks
if [[ "$sdk" = iphoneos ]]; then
  codesign --remove-signature "$ext/StrideWidgets" 2>/dev/null || true
  (cd build && zip -qr Stride-Widgets.ipa Payload && unzip -tq Stride-Widgets.ipa)
else
  codesign -s - --force "$ext"
  codesign -s - --force "$out"
fi
