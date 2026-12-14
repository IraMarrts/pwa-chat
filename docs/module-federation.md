# Enhanced Module Federation для профиля

В чате оболочка читает URL профиля из JSON-конфигурации во время работы и регистрирует его через `registerRemotes` экземпляра `createInstance` из `@module-federation/runtime`. При открытии профиля она загружает экспорт `./ProfilePage` через ESM-контейнер `remoteEntry.js`. Сборка профиля дополнительно выпускает `mf-manifest.json`. Оболочка использует прямой URL контейнера. Генерация деклараций `dts`, пользовательские runtime-плагины и опережающая загрузка профиля в этой интеграции отключены. [Использование runtime](https://module-federation.io/guide/runtime/)

## Manifest

Приложение чата играет роль host, отдельная сборка профиля — роль remote. На стороне remote опция `manifest: true` плагина `@module-federation/vite` добавляет в сборку `mf-manifest.json`. Если host указывает этот файл как `entry`, runtime узнаёт адрес исполняемого `remoteEntry`, экспортируемые модули и их JS/CSS до загрузки компонента. Поля типов указывают на артефакты деклараций, когда сборка их выпускает. PWA использует свой `manifest.webmanifest` для установки чата на устройство. [Интеграция с Vite](https://module-federation.io/integrations/build-tool/vite.html) · [Manifest и Snapshot](https://module-federation.io/guide/basic/manifest-snapshot)

## Dynamic Type Hints

При включённой генерации `dts` сборка remote выпускает декларации публичных экспортов. Потребитель скачивает их в `@mf-types`. Настройки `paths` и `include` в `tsconfig.json` позволяют редактору и `tsc` проверить, например, какие свойства получает компонент профиля. Обновление деклараций во время разработки требует поддержки в инструментах обеих сборок. Локально объявленный тип компонента документирует контракт вручную и сам по себе не синхронизируется при изменении remote. [Подсказки типов](https://module-federation.io/guide/basic/type-prompt) · [Опции dts](https://module-federation.io/configure/dts)

## Runtime plugins

При использовании `createInstance` оболочка может передать экземпляр плагина в массиве `plugins`. При интеграции через плагин сборки для регистрации служит `runtimePlugins`. Его обработчик `errorLoadRemote` получает ошибку загрузки и этап, на котором она возникла. Например, при сбое получения модуля профиля плагин может вернуть резервную реализацию с тем же экспортом. Если восстановление реализовано в React-компоненте, оно действует на уровне экрана. [Runtime plugins](https://module-federation.io/guide/runtime/runtime-plugins) · [Хуки загрузки](https://module-federation.io/guide/runtime/runtime-hooks#errorloadremote)

## Preloading

Если подключить remote через manifest, host сможет начать загрузку его JS/CSS раньше. Например, можно вызвать `preloadRemote` при фокусе на кнопке профиля. Поле `nameOrAlias` выбирает remote, `exposes` ограничивает загрузку нужным экспортом, а `resourceCategory: 'sync'` загружает его синхронные зависимости. Параметр `'all'` включает и асинхронные ресурсы. Для отображения экрана host затем импортирует компонент. Доступность при следующем запуске без сети зависит от того, какие файлы профиля сохранил Service Worker. [Runtime API → preloadRemote](https://module-federation.io/guide/runtime/runtime-api#preloadremote)
