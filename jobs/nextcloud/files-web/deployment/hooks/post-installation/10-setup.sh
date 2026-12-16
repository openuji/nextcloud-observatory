#!/bin/sh
# Adapted from nextcloud-focus-check at 3810422fc7abac96aa34a1c24e83bc4c9713d497.
# The official image runs it once, as www-data, after `occ maintenance:install` and before Apache starts.
set -eu

OCC="php /var/www/html/occ"
# major.minor.patch of the running server, the same value firstrunwizard stores when the user closes it.
SERVER_VERSION=$(php -r 'require "/var/www/html/version.php"; echo implode(".", array_slice($OC_Version, 0, 3));')
echo "[10-setup] server version $SERVER_VERSION"

# English language and locale.
$OCC config:system:set default_language --value=en
$OCC config:system:set default_locale --value=en_US

# Empty skeleton: default skeleton files differ between versions and would change the Tab order.
$OCC config:system:set skeletondirectory --value=''
$OCC config:system:set templatedirectory --value=''

# D2: non-admin test user.
echo "[10-setup] creating user focus"
OC_PASS="$FOCUS_USER_PASSWORD" $OCC user:add --password-from-env --display-name='Focus Tester' focus
$OCC user:setting focus core lang en
$OCC user:setting focus core locale en_US

# D1: mark the first-run wizard as already shown, through the app's own per-user state.
# firstrunwizard shows the wizard while version_compare(CHANGELOG_VERSION, <firstrunwizard/show>, '>'),
# and WizardController::disable() stores the server's major.minor.patch there. We store the same value.
$OCC user:setting focus firstrunwizard show "$SERVER_VERSION"


echo "[10-setup] done"
