import {
  multilingualE5SmallProfile,
  parseEmbeddingModel,
} from './embedding-contract.js';

// Pure metadata: persistence must not load the native inference binding.
export const LOCAL_E5_REVISION = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
export const LOCAL_E5_MODEL = parseEmbeddingModel({
  ...multilingualE5SmallProfile(LOCAL_E5_REVISION),
  modelId: 'Xenova/multilingual-e5-small',
  preprocessingVersion: 'e5-q8-prefix-mean-pooling-l2-v1',
});
