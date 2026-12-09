/**
 * Manifest parsing for the deterministic tech-stack answer.
 *
 * GitHub's `/languages` endpoint describes file bytes; manifests describe the
 * frameworks and libraries a project actually declares. The facts layer stores
 * both and only lets the generator phrase them; it never asks the model to infer
 * a stack from prose.
 */

export interface TechStackFile {
  path: string;
  content: string;
}

const FRIENDLY_NAMES: Record<string, string> = {
  next: 'Next.js',
  react: 'React',
  'react-dom': 'React',
  vue: 'Vue',
  svelte: 'Svelte',
  '@sveltejs/kit': 'SvelteKit',
  nuxt: 'Nuxt',
  angular: 'Angular',
  express: 'Express',
  fastify: 'Fastify',
  koa: 'Koa',
  'discord.js': 'discord.js',
  'drizzle-orm': 'Drizzle ORM',
  prisma: 'Prisma',
  '@prisma/client': 'Prisma',
  pg: 'PostgreSQL (pg)',
  postgres: 'PostgreSQL',
  mysql2: 'MySQL',
  mongoose: 'MongoDB (Mongoose)',
  mongodb: 'MongoDB',
  redis: 'Redis',
  typescript: 'TypeScript',
  vite: 'Vite',
  webpack: 'Webpack',
  jest: 'Jest',
  vitest: 'Vitest',
  tailwindcss: 'Tailwind CSS',
  '@tailwindcss/postcss': 'Tailwind CSS',
  three: 'Three.js',
  '@react-three/fiber': 'React Three Fiber',
  zod: 'Zod',
  axios: 'Axios',
  dotenv: 'dotenv',
  'pg-boss': 'pg-boss',
  octokit: 'Octokit',
  '@octokit/rest': 'Octokit',
  '@octokit/app': 'Octokit',
  django: 'Django',
  flask: 'Flask',
  fastapi: 'FastAPI',
  'sqlalchemy': 'SQLAlchemy',
  'pydantic': 'Pydantic',
  'pytest': 'pytest',
  'numpy': 'NumPy',
  'pandas': 'Pandas',
  'torch': 'PyTorch',
  'tensorflow': 'TensorFlow',
  'transformers': 'Transformers',
  'requests': 'Requests',
  'spring-boot-starter-web': 'Spring Boot',
  'spring-boot-starter': 'Spring Boot',
  'spring-boot': 'Spring Boot',
  'actix-web': 'Actix Web',
  'axum': 'Axum',
  'rocket': 'Rocket',
  'tokio': 'Tokio',
  'serde': 'Serde',
  'rails': 'Ruby on Rails',
  'sinatra': 'Sinatra',
  'laravel/framework': 'Laravel',
  'symfony/framework-bundle': 'Symfony',
  'gin': 'Gin',
  'echo': 'Echo',
  'fiber': 'Fiber',
};

const VERSION_PREFIX = /^[\s"'=<>~^*]+/;

/** Turn a raw package coordinate into a stable, display-friendly name. */
export function friendlyTechName(raw: string): string {
  let name = raw.trim().toLowerCase();
  if (!name) return '';

  // Maven/Gradle coordinates: group:artifact:version
  if (name.includes(':')) {
    const parts = name.split(':').filter(Boolean);
    name = parts[1] ?? parts[0] ?? '';
  }
  // Strip Python extras and version specifiers.
  name = name
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*[<>=!~].*$/, '')
    .trim();

  const direct = FRIENDLY_NAMES[name];
  if (direct) return direct;

  // Go module paths and other slash-separated coordinates end with the
  // importable package name. Scoped npm packages keep their scope.
  if (!name.startsWith('@') && name.includes('/')) {
    name = name.split('/').filter(Boolean).at(-1) ?? name;
  }

  return FRIENDLY_NAMES[name] ?? (name || raw.trim().replace(VERSION_PREFIX, ''));
}

function addAll(target: Set<string>, values: Iterable<string>): void {
  for (const value of values) {
    const friendly = friendlyTechName(value);
    if (friendly) target.add(friendly);
  }
}

function parseJsonDependencies(content: string): string[] {
  try {
    const parsed = JSON.parse(content) as {
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
      peerDependencies?: Record<string, unknown>;
    };
    return [
      ...Object.keys(parsed.dependencies ?? {}),
      ...Object.keys(parsed.devDependencies ?? {}),
      ...Object.keys(parsed.peerDependencies ?? {}),
    ];
  } catch {
    return [];
  }
}

function parseRequirements(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line && !line.startsWith('-'))
    .map((line) => line.split(/[=<>!~;[\s]/)[0] ?? '')
    .filter(Boolean);
}

function parsePyproject(content: string): string[] {
  const names: string[] = [];
  const dependencyArray = content.match(/dependencies\s*=\s*\[([\s\S]*?)\]/i);
  if (dependencyArray?.[1]) {
    for (const match of dependencyArray[1].matchAll(/["']([^"']+)["']/g)) {
      if (match[1]) names.push(match[1]);
    }
  }
  const poetry = content.match(/\[tool\.poetry\.dependencies\]([\s\S]*?)(?:\n\[|$)/i);
  if (poetry?.[1]) {
    for (const line of poetry[1].split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=/);
      if (match?.[1] && match[1].toLowerCase() !== 'python') names.push(match[1]);
    }
  }
  return names;
}

function parsePipfile(content: string): string[] {
  const names: string[] = [];
  let inPackages = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*\[packages\]/i.test(line)) {
      inPackages = true;
      continue;
    }
    if (/^\s*\[/.test(line)) {
      inPackages = false;
      continue;
    }
    if (!inPackages) continue;
    const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=/);
    if (match?.[1]) names.push(match[1]);
  }
  return names;
}

function parseGoMod(content: string): string[] {
  const names: string[] = [];
  const blocks = [...content.matchAll(/require\s*\(([\s\S]*?)\)/gi)];
  for (const block of blocks) {
    for (const line of (block[1] ?? '').split(/\r?\n/)) {
      const match = line.trim().match(/^([^\s]+)\s+v?[\d.]+/);
      if (match?.[1]) names.push(match[1]);
    }
  }
  for (const match of content.matchAll(/^require\s+([^\s]+)\s+v?[\d.]+/gim)) {
    if (match[1]) names.push(match[1]);
  }
  return names;
}

function parseTomlSection(content: string, section: RegExp): string[] {
  const names: string[] = [];
  const match = content.match(new RegExp(`${section.source}([\\s\\S]*?)(?:\\n\\[|$)`, 'i'));
  if (!match?.[1]) return names;
  for (const line of match[1].split(/\r?\n/)) {
    const key = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=/);
    if (key?.[1]) names.push(key[1]);
  }
  return names;
}

function parseMaven(content: string): string[] {
  return [...content.matchAll(/<artifactId>\s*([^<]+?)\s*<\/artifactId>/gi)]
    .map((match) => match[1] ?? '')
    .filter(Boolean);
}

function parseGradle(content: string): string[] {
  const names: string[] = [];
  for (const match of content.matchAll(/(?:implementation|api|compile|runtimeOnly|testImplementation)\s*[('"]+\s*([^'")\s]+)/gi)) {
    if (match[1]) names.push(match[1]);
  }
  return names;
}

function parseGemfile(content: string): string[] {
  return [...content.matchAll(/^\s*gem\s+["']([^"']+)["']/gim)]
    .map((match) => match[1] ?? '')
    .filter(Boolean);
}

function parseComposer(content: string): string[] {
  try {
    const parsed = JSON.parse(content) as {
      require?: Record<string, unknown>;
      'require-dev'?: Record<string, unknown>;
    };
    return [
      ...Object.keys(parsed.require ?? {}),
      ...Object.keys(parsed['require-dev'] ?? {}),
    ].filter((name) => name !== 'php');
  } catch {
    return [];
  }
}

/**
 * Parse every recognized manifest and return a sorted, deduplicated stack.
 * Unknown and lock files are ignored.
 */
export function parseTechStack(files: readonly TechStackFile[]): string[] {
  const stack = new Set<string>();

  for (const file of files) {
    const path = file.path.replace(/\\/g, '/').toLowerCase();
    const basename = path.split('/').at(-1) ?? path;

    if (basename === 'package.json') {
      addAll(stack, parseJsonDependencies(file.content));
    } else if (basename === 'composer.json') {
      addAll(stack, parseComposer(file.content));
    } else if (basename === 'requirements.txt' || basename === 'requirements-dev.txt') {
      addAll(stack, parseRequirements(file.content));
    } else if (basename === 'pyproject.toml') {
      addAll(stack, parsePyproject(file.content));
    } else if (basename === 'pipfile') {
      addAll(stack, parsePipfile(file.content));
    } else if (basename === 'go.mod') {
      addAll(stack, parseGoMod(file.content));
    } else if (basename === 'cargo.toml') {
      addAll(stack, [
        ...parseTomlSection(file.content, /\[dependencies\]/i),
        ...parseTomlSection(file.content, /\[dev-dependencies\]/i),
      ]);
    } else if (basename === 'pom.xml') {
      addAll(stack, parseMaven(file.content));
    } else if (basename === 'build.gradle' || basename === 'build.gradle.kts') {
      addAll(stack, parseGradle(file.content));
    } else if (basename === 'gemfile') {
      addAll(stack, parseGemfile(file.content));
    }
  }

  return [...stack].sort((left, right) => left.localeCompare(right)).slice(0, 60);
}
