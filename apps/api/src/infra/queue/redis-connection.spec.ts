import { redisConnectionFromUrl } from './redis-connection.js';

describe('redisConnectionFromUrl', () => {
  it('parses host, port, credentials and db', () => {
    expect(redisConnectionFromUrl('rediss://user:p%40ss@cache.internal:6380/2')).toMatchObject({
      host: 'cache.internal',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 2,
      tls: {},
    });
  });

  it('defaults port and db', () => {
    expect(redisConnectionFromUrl('redis://localhost')).toMatchObject({
      host: 'localhost',
      port: 6379,
      db: 0,
    });
  });
});
