# Calculadora AMAPOLA · impresión 3D (COP)

Calculadora web para cotizar impresiones 3D en pesos colombianos. Analiza **G-code**, **STL** y **3MF** en el navegador (sin subir archivos a un servidor) y genera cotización en **PDF**.

**Sitio publicado:** [https://fredesa.github.io/calcudora-pola-imp-3d/](https://fredesa.github.io/calcudora-pola-imp-3d/)

## Desarrollo local

```bash
npm ci
npm run dev
```

## Pruebas y build

```bash
npm test
GITHUB_ACTIONS=true npm run build
npm run preview
```

## Despliegue

Cada push a `main` ejecuta `.github/workflows/deploy.yml` (tests + build + GitHub Pages). En el repositorio, **Settings → Pages → Source: GitHub Actions**.

## Funciones

- Costeo COP con redondeo a $1.000 por unidad
- Niveles sugeridos: Rápido, Recomendado, Premium
- Perfil de costos y última sesión en `localStorage`
- PDF con marca AMAPOLA