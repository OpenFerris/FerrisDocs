// Ferris documentation site.
//
// Astro is the framework; Vite is its bundler/dev server (Astro embeds Vite
// directly, so the `vite` block below configures the same pipeline that serves
// `npm run dev` and builds `npm run build`). Starlight provides the docs shell:
// sidebar, search, dark mode, table of contents and accessibility.
import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightVersions from 'starlight-versions';
import { satteri } from '@astrojs/markdown-satteri';

const repo = 'https://github.com/OpenFerris/FerrisDocs';
const base = '/FerrisDocs';

/** Prefix one root-relative local path with the project-page base. */
function withBase(path) {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  const trimmed = base.replace(/\/+$/, '');
  if (path === trimmed || path.startsWith(`${trimmed}/`) || path.startsWith(`${trimmed}?`) || path.startsWith(`${trimmed}#`)) {
    return path;
  }
  return `${trimmed}${path}`;
}

/** HAST plugin: apply the base to Markdown/MDX `<a href>` links.
 *  Starlight prefixes its own navigation, but plain Markdown links are
 *  authored root-relative and must resolve in dev as well as after a build. */
const prefixBaseLinks = {
  name: 'ferris-prefix-base-links',
  element: {
    filter: ['a'],
    visit(node, ctx) {
      const href = node.properties?.href;
      if (typeof href === 'string') {
        const next = withBase(href);
        if (next !== href) ctx.setProperty(node, 'href', next);
      }
    },
  },
};

// One source of truth for the facts the shell repeats. The docs repo is
// standalone: `project.json` is bumped by the release process together with
// FerrisCore/FerrisFramework (Cargo + WIT), so the site can be built in
// isolation without reading a sibling checkout.
const project = JSON.parse(readFileSync(new URL('./project.json', import.meta.url), 'utf8'));
const { version, crates, toolchain } = project;
if (!version || !crates || !toolchain) {
  throw new Error('docs-site: project.json needs version, crates and toolchain');
}

export default defineConfig({
  site: 'https://openferris.github.io',
  base,
  // No `site` is hardcoded: the public domain is decided when the site is
  // published. Set it there (for example in the deploy environment) so
  // canonical URLs and the sitemap use the real origin instead of a guess.
  integrations: [
    starlight({
      title: 'Ferris',
      description:
        'Full-stack web framework in Rust, metadata-driven and with WASM apps.',
      logo: {
        src: './src/assets/logo.svg',
        alt: 'Ferris',
      },
      favicon: '/favicon.svg',
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: repo }],
      editLink: {
        baseUrl: `${repo}/edit/master/`,
      },
      customCss: ['./src/styles/custom.css'],
      plugins: [
        starlightVersions({
          // Archived copies live under /<slug>/ and stay frozen. The current
          // docs are the working copy, so the label says `dev`: a release
          // archives them and bumps Cargo.toml, never the other way around.
          current: { label: `v${version} (dev)` },
          versions: [{ slug: '0.2', label: 'v0.2.0' }],
        }),
      ],
      components: {
        Footer: './src/components/Footer.astro',
      },
      head: [
        {
          tag: 'link',
          attrs: {
            rel: 'alternate',
            type: 'text/markdown',
            href: `${base}/llms.txt`,
            title: 'Ferris documentation for LLMs',
          },
        },
        {
          tag: 'link',
          attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'preconnect',
            href: 'https://fonts.gstatic.com',
            crossorigin: 'anonymous',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'stylesheet',
            href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap',
          },
        },
      ],
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 4 },
      pagination: true,
      lastUpdated: false,
      sidebar: [
        {
          label: 'Ferris (framework)',
          items: [
            {
              label: 'Getting started',
              items: [
                { label: 'Overview', link: '/getting-started/' },
                { label: 'Installation', slug: 'getting-started/instalacion' },
                { label: 'Quick start', slug: 'getting-started/inicio-rapido' },
                { label: 'Project structure', slug: 'getting-started/estructura-proyecto' },
                { label: 'Your first DocType', slug: 'getting-started/primer-doctype' },
              ],
            },
            {
              label: 'Architecture',
              items: [
                { label: 'Overview', link: '/arquitectura/' },
                { label: `The ${crates} crates`, slug: 'arquitectura/crates' },
                { label: 'Native modules', slug: 'arquitectura/modulos-nativos' },
                { label: 'Architecture decisions', slug: 'arquitectura/decisiones' },
                { label: 'Data model', slug: 'arquitectura/modelo-de-datos' },
                { label: 'Lifecycle', slug: 'arquitectura/ciclo-de-vida' },
                { label: 'HTTP request', slug: 'arquitectura/peticion-http' },
              ],
            },
            {
              label: 'Concepts',
              items: [
                { label: 'Index', link: '/conceptos/' },
                { label: 'DocTypes', slug: 'conceptos/doctypes' },
                { label: 'Fields and fieldtypes', slug: 'conceptos/campos-y-fieldtypes' },
                { label: 'DocStatus', slug: 'conceptos/docstatus' },
                { label: 'Naming', slug: 'conceptos/naming' },
                { label: 'Virtual fields', slug: 'conceptos/campos-virtuales' },
                { label: 'Virtual DocTypes', slug: 'conceptos/doctypes-virtuales' },
                { label: 'Controllers and hooks', slug: 'conceptos/controladores' },
                { label: 'Permissions', slug: 'conceptos/permisos' },
                { label: 'Actions, Links and Customize', slug: 'conceptos/actions-links-customize' },
                { label: 'Workflows', slug: 'conceptos/workflows' },
              ],
            },
            {
              label: 'Guides',
              items: [
                { label: 'Index', link: '/guias/' },
                { label: 'Forms', slug: 'guias/formularios' },
                { label: 'Lists and views', slug: 'guias/listas-y-vistas' },
                { label: 'Dashboards', slug: 'guias/dashboards' },
                { label: 'Widgets', slug: 'guias/widgets' },
                { label: 'Jobs and scheduler', slug: 'guias/trabajos-y-scheduler' },
                { label: 'Realtime', slug: 'guias/realtime' },
                { label: 'Files', slug: 'guias/archivos' },
                { label: 'Email', slug: 'guias/email' },
                { label: 'Public site', slug: 'guias/sitio-publico' },
                { label: 'Reports and printing', slug: 'guias/informes-e-impresion' },
                { label: 'Scripts', slug: 'guias/scripts' },
                { label: 'Integrations', slug: 'guias/integraciones' },
                { label: 'App signing and grants', slug: 'guias/firma-de-apps' },
                { label: 'Multi-tenant', slug: 'guias/multi-tenant' },
                { label: 'Themes and UI', slug: 'guias/temas-y-ui' },
              ],
            },
            {
              label: 'CLI',
              items: [
                { label: 'Command reference', link: '/cli/' },
                { label: 'ferris init and context', slug: 'cli/init-y-contexto' },
                { label: 'ferris new', slug: 'cli/new' },
                { label: 'ferris dev', slug: 'cli/dev' },
                { label: 'ferris serve and run', slug: 'cli/serve-y-run' },
                { label: 'ferris build and deploy', slug: 'cli/build-y-deploy' },
                { label: 'ferris app', slug: 'cli/app' },
                { label: 'ferris migrate', slug: 'cli/migrate' },
                { label: 'ferris generate', slug: 'cli/generate' },
                { label: 'ferris tenant', slug: 'cli/tenant' },
                { label: 'ferris shell and benchmark', slug: 'cli/shell-benchmark' },
                { label: 'ferris info, doctor and config', slug: 'cli/info-doctor-config' },
                { label: 'ferris role-permissions', slug: 'cli/role-permissions' },
              ],
            },
            {
              label: 'Configuration',
              items: [
                { label: 'config/ferris.toml', link: '/configuracion/' },
                { label: 'Server', slug: 'configuracion/servidor' },
                { label: 'Database', slug: 'configuracion/base-de-datos' },
                { label: 'Authentication', slug: 'configuracion/autenticacion' },
                { label: 'Build features', slug: 'configuracion/features' },
                { label: 'Services', slug: 'configuracion/servicios' },
                { label: 'Secrets', slug: 'configuracion/secretos' },
                { label: 'Apps', slug: 'configuracion/apps' },
                { label: 'Sites', slug: 'configuracion/sites' },
                { label: 'i18n and locales', slug: 'configuracion/i18n' },
              ],
            },
            {
              label: 'HTTP API',
              items: [
                { label: 'Index', link: '/api/' },
                { label: 'Authentication', slug: 'api/autenticacion' },
                { label: 'Resources', slug: 'api/recursos' },
                { label: 'Metadata and DocTypes', slug: 'api/metadatos' },
                { label: 'DocType builder', slug: 'api/doctype-builder' },
                { label: 'Methods, JSON-RPC and Batch', slug: 'api/metodos-rpc-graphql' },
                { label: 'Errors and permissions', slug: 'api/errores-y-permisos' },
                { label: 'OpenAPI', slug: 'api/openapi' },
              ],
            },
            {
              label: 'Desk (frontend)',
              items: [
                { label: 'Index', link: '/frontend/' },
                { label: 'The Desk', slug: 'frontend/desk' },
                { label: 'Component library', slug: 'frontend/componentes-ui' },
                { label: 'Forms', slug: 'frontend/formularios' },
                { label: 'Desk API', slug: 'frontend/api-desk' },
                { label: 'Lists and tables', slug: 'frontend/listas' },
                { label: 'Dashboards and widgets', slug: 'frontend/dashboards-y-widgets' },
                { label: 'Theming', slug: 'frontend/theming' },
                { label: 'Desk SPA and build', slug: 'frontend/ssr-hidratacion' },
              ],
            },
            {
              label: 'Operations',
              items: [
                { label: 'Index', link: '/operaciones/' },
                { label: 'Deployment', slug: 'operaciones/despliegue' },
                { label: 'Production', slug: 'operaciones/produccion' },
                { label: 'Security', slug: 'operaciones/seguridad' },
                { label: 'Observability', slug: 'operaciones/observabilidad' },
                { label: 'History and retention', slug: 'operaciones/historial-y-retencion' },
                { label: 'Backup and migrations', slug: 'operaciones/backup-y-migraciones' },
              ],
            },
            {
              label: 'Reference',
              items: [
                { label: 'Index', link: '/referencia/' },
                { label: 'Included DocTypes', slug: 'referencia/doctypes-incluidos' },
                { label: 'Fieldtypes', slug: 'referencia/fieldtypes' },
                { label: 'Metadata rules', slug: 'referencia/reglas' },
                { label: 'Frappe parity', slug: 'referencia/paridad-frappe' },
                { label: 'Errors', slug: 'referencia/errores' },
                { label: 'Host features', slug: 'referencia/host-features' },
                { label: 'Environment variables', slug: 'referencia/variables-entorno' },
                { label: 'Versioning and compatibility', slug: 'referencia/versionado' },
                { label: 'Documentation for LLMs', slug: 'referencia/llms' },
                { label: 'Glossary', slug: 'referencia/glosario' },
              ],
            },
            {
              label: 'Contributing',
              items: [
                { label: 'Index', link: '/contribuir/' },
                { label: 'Development environment', slug: 'contribuir/entorno' },
                { label: 'Code style', slug: 'contribuir/estilo' },
                { label: 'Tests', slug: 'contribuir/pruebas' },
                { label: 'Documentation', slug: 'contribuir/documentacion' },
              ],
            },
          ],
        },
        {
          label: 'WASM apps',
          items: [
            { label: 'Overview', link: '/apps/' },
            { label: 'Getting started', slug: 'apps/getting-started' },
            { label: 'The WIT contract', slug: 'apps/wit' },
            { label: 'Async and threads', slug: 'apps/async-y-hilos' },
            { label: 'descriptor and describe()', slug: 'apps/descriptor' },
            { label: 'Capabilities', slug: 'apps/capacidades' },
            { label: 'Lifecycle', slug: 'apps/ciclo-de-vida' },
            { label: 'World, routes and methods', slug: 'apps/mundo-y-rutas' },
            { label: 'Data and API', slug: 'apps/data' },
            { label: 'Base methods', slug: 'apps/metodos-base' },
            { label: 'Actions', slug: 'apps/acciones' },
            { label: 'UI extensions', slug: 'apps/ui-extensions' },
            { label: 'Building the component', slug: 'apps/building' },
            {
              label: 'Languages',
              items: [
                { label: 'Comparison', link: '/apps/languages/' },
                { label: 'Rust', slug: 'apps/languages/rust' },
                { label: 'Python', slug: 'apps/languages/python' },
                { label: 'JavaScript and TypeScript', slug: 'apps/languages/javascript' },
                { label: 'Go', slug: 'apps/languages/go' },
                { label: 'C, C++, C# and others', slug: 'apps/languages/other' },
              ],
            },
            { label: 'Debugging', slug: 'apps/depuracion' },
            { label: 'Distribution', slug: 'apps/distribution' },
          ],
        },
      ],
    }),
  ],
  markdown: {
    processor: satteri({ hastPlugins: [prefixBaseLinks] }),
  },
  // Astro's dev server and build are Vite underneath. Keeping the block here
  // documents that the pipeline is Vite and gives one place to tune it.
  vite: {
    define: {
      __FERRIS_VERSION__: JSON.stringify(version),
      __FERRIS_CRATES__: JSON.stringify(crates),
      __FERRIS_TOOLCHAIN__: JSON.stringify(toolchain),
    },
    build: {
      target: 'es2022',
    },
    server: {
      // Fail loudly when the port is taken instead of silently moving to
      // 4322/4323 and leaving the browser pointed at a stale server. A stale
      // server is what turns `/@vite/client` into `text/html` (a 404/fallback
      // page) and the browser then blocks the module by MIME type.
      port: 4321,
      strictPort: true,
    },
  },
});
