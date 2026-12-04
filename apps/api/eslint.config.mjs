// @ts-check
import eslint from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Backend ESLint (NestJS + Drizzle). Independent of the root ESLint (Next), which ignores
 * `apps/**` on purpose: each package is checked separately. Uses the typescript-eslint
 * "type-checked" preset (backed by the tsconfig) for type-aware rules.
 */
export default tseslint.config(
  {
    ignores: ['dist/**', 'drizzle/**', 'eslint.config.mjs', 'drizzle.config.ts'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      // Nest uses decorators and DI: some patterns trigger false positives.
      '@typescript-eslint/no-extraneous-class': 'off',
      // Deliberate "fire-and-forget" promises are marked with `void`; anything else is an error.
      '@typescript-eslint/no-floating-promises': 'error',
      // Same trio as the root. `consistent-type-imports` does not report in files with decorators
      // (with `emitDecoratorMetadata`, Nest's injection needs the import at runtime).
      '@typescript-eslint/consistent-type-imports': ['error', { disallowTypeAnnotations: false }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      // The package is native ESM: CommonJS globals do not exist at runtime even though
      // `@types/node` declares them.
      'no-restricted-globals': [
        'error',
        ...['__dirname', '__filename', 'require'].map((name) => ({
          name,
          message: 'Native ESM: use `import.meta.dirname` / `import.meta.filename` / `import`.',
        })),
      ],
      // Another user's resource answers 404, never 403, so the API does not reveal which ids exist.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@nestjs/common',
              importNames: ['ForbiddenException'],
              message: 'Ownership failures answer 404 (`NotFoundException`): a 403 reveals that the id exists.',
            },
          ],
        },
      ],
      // Request bodies are validated by zod through one path: the parameter's `ZodValidationPipe`.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "Decorator > CallExpression[callee.name='Body']:not(:has(NewExpression[callee.name='ZodValidationPipe']))",
          message: 'Validate the body with `@Body(new ZodValidationPipe(schema))`.',
        },
      ],
    },
  },
  // DTO schemas reject unknown fields (400) instead of silently dropping them.
  {
    files: ['src/**/dto/*.dto.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='z'][callee.property.name=/^(object|looseObject)$/]",
          message: 'DTO schemas use `z.strictObject`: an unknown field must be a 400, not silently dropped.',
        },
      ],
    },
  },
  // Lot aggregation uses exact fixed-point arithmetic on the `numeric` strings: a trip through
  // `number` shifts average prices by cents.
  {
    files: ['src/positions/lot-aggregate.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name=/^(Number|parseFloat|parseInt)$/], MemberExpression[object.name='Number'][property.name=/^parse/], UnaryExpression[operator='+']",
          message: 'Keep lot arithmetic exact: parse decimals to `bigint`, never to `number`.',
        },
      ],
    },
  },
  // The prod-only guard on the manual price refresh is a real permission check, not ownership.
  {
    files: ['src/prices/prices.controller.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
