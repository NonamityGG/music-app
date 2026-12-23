# Подпись Android

Старый общий ключ скомпрометирован. Не используй его повторно. Смена пароля не заменяет ключ. Для установки APK с новой подписью может потребоваться переустановка. До удаления приложения сохрани данные, а на ТВ сначала восстанови штатный домашний экран. Если приложение распространяется через Play App Signing, согласуй замену ключа в Play Console до выпуска.

## Создание на личном ПК

В корне проекта с Node.js и JDK 21 выполни один раз `node tools/init-signing.mjs`. Задай разные случайные пароли из менеджера паролей. Утилита пропускает существующие хранилища. Сделай зашифрованную резервную копию файлов и храни пароли отдельно. Не добавляй ключи и пароли в Git и не отправляй в чат.

| Приложение | Файл в домашней папке | Пароль в окружении | Секрет GitHub для файла |
| --- | --- | --- | --- |
| Плеер | .rezonans/player-v2.p12 | REZONANS_PLAYER_PASSWORD | REZONANS_PLAYER_P12_BASE64 |
| ТВ | .rezonans/tv-v2.p12 | REZONANS_TV_PASSWORD | REZONANS_TV_P12_BASE64 |

## Локальная сборка в PowerShell

Сначала подготовь веб-файлы по README. Для плеера из корня проекта выполни

```powershell
$env:REZONANS_PLAYER_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Пароль плеера' -AsSecureString)).Password
try {
    .\android\gradlew.bat -p android assembleRelease --no-daemon --no-configuration-cache
} finally {
    Remove-Item Env:REZONANS_PLAYER_PASSWORD
}
```

Для ТВ после `node tv/build.mjs` используй REZONANS_TV_PASSWORD и команду `.\tv\android\gradlew.bat -p tv/android assembleRelease --no-daemon --no-configuration-cache`. Отладочные сборки используют штатный отладочный ключ Android.

Проверь результат командой `apksigner verify --verbose --print-certs ПУТЬ_К_APK` из Android SDK Build Tools. Сравни SHA-256 сертификата с выводом `keytool -list -v -keystore "$HOME/.rezonans/player-v2.p12"` или аналогичной командой для ТВ.

## GitHub Actions

Для локальной сборки секреты GitHub не нужны. Для ручного выпуска настрой защищённые окружения `android-player` и `android-tv` с разрешением только для main. В каждом задай два секрета из соответствующей строки таблицы. Файл передаётся в Base64, это секрет. До настройки проверь права доступа и сценарии сборки. Запуск workflow с флагом publish публикует релиз. Обычный push ничего не публикует в этих двух сценариях.
