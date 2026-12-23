# Kosmo Panel

[![Release](https://img.shields.io/github/v/release/Kosmofil/kosmo-panel?style=flat-square)](https://github.com/Kosmofil/kosmo-panel/releases)
[![HACS](https://img.shields.io/badge/HACS-Custom-41BDF5?style=flat-square)](https://hacs.xyz/docs/faq/custom_repositories/)

**Kosmo Panel** — кастомная визуальная панель-карточка для Home Assistant: тёмная тема, живые графики, динамические эффекты и настраиваемая сетка виджетов.

## Возможности

- 🌑 Тёмная тема: glassmorphism, свечение, анимации
- 📈 Живые графики на Chart.js (интервал и глубина настраиваются)
- 🧩 Три типа виджетов: `sensor`, `chart`, `button`
- 🎨 Настройка акцентного цвета и числа колонок
- 📦 Установка через HACS в пару кликов

## Установка

### HACS (рекомендуется)

1. HACS → ⋮ (три точки) → **Custom repositories**.
2. Добавьте URL `https://github.com/Kosmofil/kosmo-panel`, категория **Dashboard**.
3. Найдите **Kosmo Panel** в HACS и нажмите **Download / Install**.
4. Перезагрузите страницу браузера (`Ctrl+F5`).

HACS добавляет ресурс автоматически. Если карточка не появилась — проверьте ресурс вручную (раздел «Если карточка не появилась»).

### Вручную (без HACS)

1. Скачайте `kosmo-panel.js` из [последнего релиза](https://github.com/Kosmofil/kosmo-panel/releases/latest).
2. Положите файл в папку `config/www/`.
3. Добавьте ресурс: **Настройки → Дашборды → ⋮ → Ресурсы → Добавить ресурс**:
   - URL: `/local/kosmo-panel.js`
   - Тип: **Модуль JavaScript**
4. Перезагрузите страницу браузера.

## Добавление на дашборд

1. Откройте дашборд → ⋮ → **Изменить дашборд**.
2. Нажмите **+ Добавить карточку**.
3. Найдите **Kosmo Panel** в списке (или выберите режим **Вручную**).
4. Вставьте конфигурацию и сохраните.

Минимальный пример:

```yaml
type: custom:kosmo-panel
widgets:
  - type: sensor
    entity: sensor.living_room_temperature
```

## Конфигурация

### Параметры карточки

| Параметр  | Тип    | По умолчанию | Описание                          |
|-----------|--------|--------------|-----------------------------------|
| `title`   | string | `Kosmo Panel`| Заголовок панели                  |
| `columns` | number | `3`          | Число колонок сетки               |
| `accent`  | string | `#7c4dff`    | Акцентный цвет (подсветка, графики по умолчанию) |
| `widgets` | list   | —            | Список виджетов                   |

### Виджеты

Общие параметры: `type`, `entity`, `name`.

**`sensor`** — значение сущности крупно, с единицей измерения и иконкой.

**`chart`** — живой график числовой сущности:

| Параметр   | По умолчанию | Описание                              |
|------------|--------------|---------------------------------------|
| `span`     | `1`          | Сколько колонок сетки занимает виджет |
| `interval` | `5`          | Период добавления точки, сек          |
| `points`   | `60`         | Максимум точек на графике             |
| `color`    | accent       | Цвет линии                            |

**`button`** — плитка-переключатель (`light`, `switch`, `fan`, `input_boolean`): клик вызывает toggle / turn_on.

### Полный пример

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

## Если карточка не появилась

1. Проверьте ресурс: **Настройки → Дашборды → ⋮ → Ресурсы**:
   - при установке через HACS: `/hacsfiles/kosmo-panel/kosmo-panel.js`
   - при ручной установке: `/local/kosmo-panel.js`
   Тип — **Модуль JavaScript**.
2. Перезагрузите страницу с очисткой кэша: `Ctrl+F5`.
3. Откройте консоль браузера (F12 → Console) и посмотрите ошибки.

## Разработка

```bash
npm install
npm run dev     # сборка с наблюдением за файлами
npm run build   # прод-сборка в dist/
```

### Выпуск новой версии

```bash
git commit -am "new feature"
git push
git tag v0.x.y
git push origin v0.x.y
```

GitHub Actions сам соберёт `kosmo-panel.js` и прикрепит его к релизу — HACS предложит обновление.

## Планы

- [ ] Реальная история для графиков (history API Home Assistant)
- [ ] Виджеты: gauge, weather, media-player
- [ ] Визуальный редактор конфигурации в редакторе дашборда
- [ ] Пресеты тем и эффектов

## Лицензия

MIT