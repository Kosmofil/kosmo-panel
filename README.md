# Kosmo Panel

Кастомная визуальная панель для Home Assistant: живые графики, тёмная тема, динамичные эффекты.

## Установка через HACS
1. HACS → ⋮ → Custom repositories
2. URL: `https://github.com/ТВОЙ_НИК/kosmos-panel`, категория: **Dashboard**
3. Найди **Kosmo Panel** → Download

## Ручная установка
Скопируй `dist/kosmo-panel.js` в `/config/www/` и подключи ресурс:
```yaml
url: /local/kosmo-panel.js
type: module
```

## Пример конфигурации
```yaml
type: custom:kosmo-panel
title: Kosmo — Гостиная
columns: 3
accent: "#7c4dff"
widgets:
  - type: sensor
    entity: sensor.living_room_temperature
    name: Температура
  - type: chart
    entity: sensor.living_room_co2
    name: CO2
    span: 2
    interval: 5
    points: 60
    color: "#00e5ff"
  - type: button
    entity: light.living_room
    name: Свет
```

## Разработка
```bash
npm install
npm run dev     # watch-сборка
npm run build   # прод-сборка в dist/
```

## Лицензия
MIT