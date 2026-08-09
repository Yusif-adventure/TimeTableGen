import fs from 'fs/promises';
import path from 'path';

export interface AppMetrics {
  exports: number;
}

const metricsFile = path.resolve(__dirname, '../../metrics.json');

async function readMetricsFile(): Promise<AppMetrics> {
  try {
    const contents = await fs.readFile(metricsFile, 'utf8');
    return JSON.parse(contents) as AppMetrics;
  } catch (error) {
    return { exports: 0 };
  }
}

async function writeMetricsFile(metrics: AppMetrics): Promise<void> {
  await fs.writeFile(metricsFile, JSON.stringify(metrics, null, 2), 'utf8');
}

export async function getMetrics(): Promise<AppMetrics> {
  return readMetricsFile();
}

export async function incrementExportCount(): Promise<void> {
  const metrics = await readMetricsFile();
  metrics.exports += 1;
  await writeMetricsFile(metrics);
}
