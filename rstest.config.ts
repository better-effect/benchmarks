import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
});
