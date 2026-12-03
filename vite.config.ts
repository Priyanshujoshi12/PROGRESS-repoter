import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'firebase-firestore', test: /node_modules[\\/]@firebase[\\/]firestore/, priority: 20 },
            { name: 'firebase-auth', test: /node_modules[\\/]@firebase[\\/]auth/, priority: 20 },
            { name: 'firebase-storage', test: /node_modules[\\/]@firebase[\\/]storage/, priority: 20 },
            { name: 'firebase-core', test: /node_modules[\\/]@firebase[\\/]/, priority: 10 },
            { name: 'firebase-sdk', test: /node_modules[\\/]firebase[\\/]/, priority: 10 },
            { name: 'vendor', test: /node_modules[\\/]/, entriesAware: true, priority: 1 },
          ],
        },
      },
    },
  },
});
