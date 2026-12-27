import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/** @type {import('@storybook/angular-vite').StorybookConfig} */
const config = {
  addons: [
    getAbsolutePath('@storybook/addon-docs'),
    getAbsolutePath('@storybook/addon-themes')
  ],
  core: {
    disableTelemetry: true
  },
  framework: {
    name: getAbsolutePath('@storybook/angular-vite'),
    options: {
      compodoc: false,
      inlineStylesExtension: 'scss'
    }
  },
  staticDirs: [
    {
      from: '../../../apps/client/src/assets',
      to: '/assets'
    }
  ],
  stories: ['../**/*.stories.@(js|jsx|ts|tsx|mdx)'],
  viteFinal: (viteConfig) => {
    return {
      ...viteConfig,
      resolve: {
        ...viteConfig.resolve,
        // Needed by the dev server to resolve the paths of tsconfig.base.json
        tsconfigPaths: true
      }
    };
  }
};

export default config;

function getAbsolutePath(value) {
  return dirname(require.resolve(join(value, 'package.json')));
}
