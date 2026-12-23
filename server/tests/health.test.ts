import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('GET /api/v1/health', () => {
  const app = createApp();

  it('répond ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('ajoute les en-têtes de sécurité (helmet)', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('signale une base non configurée sur /ready', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(503);
  });

  it('renvoie un 404 JSON pour une route d’API inconnue', async () => {
    const res = await request(app).get('/api/v1/inexistant');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });
});
