const fs = require('node:fs');
const path = require('node:path');
for (const name of ['all-MiniLM-L6-v2','mobilebert-uncased-mnli']) {
    const folder = path.join(__dirname, '..', 'resources', 'models', 'Xenova', name);
    for (const file of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx']) {
        if (fs.statSync(path.join(folder, file)).size < (file.endsWith('.onnx') ? 1000000 : 1)) {
            throw Error('Incomplete model file ' + name + '/' + file + '. Restore resources/models from GitHub.');
        }
    }
}
