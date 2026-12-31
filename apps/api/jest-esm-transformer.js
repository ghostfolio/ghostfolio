const ts = require('typescript');

// Jest loads the API code as CommonJS and cannot load ES modules. This
// transformer converts a package that contains only ES modules to CommonJS. It
// also replaces `import.meta.url`, which is not available in CommonJS.
module.exports = {
  process(sourceText, sourcePath) {
    const { outputText } = ts.transpileModule(
      sourceText.replaceAll(
        'import.meta.url',
        "require('node:url').pathToFileURL(__filename).href"
      ),
      {
        compilerOptions: {
          esModuleInterop: true,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022
        },
        fileName: sourcePath
      }
    );

    return { code: outputText };
  }
};
