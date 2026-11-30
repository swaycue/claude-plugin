#!/bin/sh
# Zip the plugin as Claude installs it: no packages, tests or output.
set -eu
cd "$(dirname "$0")/.."
rm -f ../swaycue-plugin.zip
zip -qr ../swaycue-plugin.zip . -x 'node_modules/*' 'out/*' 'test/*' '*.DS_Store'
unzip -Z1 ../swaycue-plugin.zip
