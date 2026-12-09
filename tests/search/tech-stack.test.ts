import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyTechName, parseTechStack } from '../../src/search/tech-stack';

test('friendly names normalise package coordinates', () => {
  assert.equal(friendlyTechName('react'), 'React');
  assert.equal(friendlyTechName('@sveltejs/kit'), 'SvelteKit');
  assert.equal(friendlyTechName('org.springframework:spring-boot-starter-web:3.2.0'), 'Spring Boot');
  assert.equal(friendlyTechName('requests>=2.0'), 'Requests');
});

test('parses Node, Python, Go and JVM manifests into one sorted stack', () => {
  const stack = parseTechStack([
    {
      path: 'package.json',
      content: JSON.stringify({
        dependencies: { next: '15', 'discord.js': '14', 'drizzle-orm': '0.45' },
        devDependencies: { typescript: '5', vitest: '3' },
      }),
    },
    {
      path: 'requirements.txt',
      content: 'fastapi==0.115\npydantic>=2\n# comment\n',
    },
    {
      path: 'go.mod',
      content: 'module example\n\nrequire (\n  github.com/gin-gonic/gin v1.10.0\n)\n',
    },
    {
      path: 'pom.xml',
      content: '<project><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>',
    },
  ]);

  for (const expected of [
    'Next.js',
    'discord.js',
    'Drizzle ORM',
    'TypeScript',
    'Vitest',
    'FastAPI',
    'Pydantic',
    'Gin',
    'Spring Boot',
  ]) {
    assert.ok(stack.includes(expected), `missing ${expected}`);
  }
  assert.deepEqual(stack, [...stack].sort((left, right) => left.localeCompare(right)));
});
