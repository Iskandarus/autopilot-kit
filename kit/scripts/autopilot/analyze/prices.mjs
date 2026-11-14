// The price table (dollars per million tokens per model) and the API-equivalent cost of a usage; a model the table lacks has no cost.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PER = 1_000_000;
const WRITE_5M_FACTOR = 1.25;
const WRITE_1H_FACTOR = 2;
export const DEFAULT_PRICES = join(dirname(fileURLToPath(import.meta.url)), 'prices.json');

export function loadPrices(path = DEFAULT_PRICES) {
  return JSON.parse(readFileSync(path, 'utf8')).models;
}

export function costOf(prices, message) {
  const price = prices[message.model];
  if (!price) return null;
  const write5m = price.cacheWrite5m ?? price.input * WRITE_5M_FACTOR;
  const write1h = price.cacheWrite1h ?? price.input * WRITE_1H_FACTOR;
  return (message.input * price.input + message.output * price.output + message.cacheWrite5m * write5m + message.cacheWrite1h * write1h + message.cacheRead * price.cacheRead) / PER;
}
