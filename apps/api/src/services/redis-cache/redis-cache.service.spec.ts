import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';

import { Cache } from '@nestjs/cache-manager';
import { Logger } from '@nestjs/common';

import { RedisCacheService } from './redis-cache.service';

describe('RedisCacheService', () => {
  describe('isHealthy', () => {
    const values = new Map<string, string>();
    const set = jest.fn<Promise<string>, [string, string, number]>();
    const get = jest.fn<Promise<string | undefined>, [string]>();
    const del = jest.fn<Promise<boolean>, [string]>();
    let logError: jest.SpiedFunction<Logger['error']>;
    let service: RedisCacheService;

    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00Z'));
      logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      values.clear();
      set.mockReset().mockImplementation((key, value) => {
        values.set(key, value);
        return Promise.resolve(value);
      });
      get.mockReset().mockImplementation((key) => {
        return Promise.resolve(values.get(key));
      });
      del.mockReset().mockImplementation((key) => {
        return Promise.resolve(values.delete(key));
      });

      service = new RedisCacheService(
        { set, get, del, stores: [{ on: jest.fn() }] } as unknown as Cache,
        {} as ConfigurationService
      );
    });

    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    it('clears the timeout before removing the key after a successful check', async () => {
      let timerCountAtRemoval: number | undefined;
      del.mockImplementationOnce((cacheKey) => {
        timerCountAtRemoval = jest.getTimerCount();
        return Promise.resolve(values.delete(cacheKey));
      });

      await expect(service.isHealthy()).resolves.toBe(true);
      expect(jest.getTimerCount()).toBe(0);
      expect(timerCountAtRemoval).toBe(0);
      expect(set).toHaveBeenCalledWith(
        expect.stringMatching(/^__health_check__[\da-f]{32}$/),
        Date.now().toString(),
        5000
      );
      const [[key]] = set.mock.calls;
      expect(get).toHaveBeenCalledWith(key);
      expect(del).toHaveBeenCalledTimes(1);
      expect(del).toHaveBeenCalledWith(key);
    });

    it('clears the timeout when writing the key fails', async () => {
      set.mockRejectedValueOnce(new Error('set failed'));

      await expect(service.isHealthy()).resolves.toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(logError).toHaveBeenCalledWith('set failed');
      expect(get).not.toHaveBeenCalled();
      expect(del).toHaveBeenCalledWith(set.mock.calls[0][0]);
    });

    it('clears the timeout when reading the key fails', async () => {
      get.mockRejectedValueOnce(new Error('get failed'));

      await expect(service.isHealthy()).resolves.toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(logError).toHaveBeenCalledWith('get failed');
      expect(del).toHaveBeenCalledWith(set.mock.calls[0][0]);
    });

    it('clears the timeout when the value does not match', async () => {
      get.mockResolvedValueOnce('unexpected');

      await expect(service.isHealthy()).resolves.toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(logError).toHaveBeenCalledWith(
        'Redis health check failed: value mismatch'
      );
      expect(del).toHaveBeenCalledWith(set.mock.calls[0][0]);
    });

    it('fails and removes the key after five seconds if Redis is pending', async () => {
      get.mockImplementationOnce(
        () =>
          new Promise(() => {
            // Redis stays pending until the health check times out.
          })
      );

      const health = service.isHealthy();
      expect(jest.getTimerCount()).toBe(1);

      await jest.advanceTimersByTimeAsync(4999);
      expect(logError).not.toHaveBeenCalled();
      expect(del).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1);
      await expect(health).resolves.toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(logError).toHaveBeenCalledWith(
        'Redis health check failed: timeout'
      );
      expect(del).toHaveBeenCalledWith(set.mock.calls[0][0]);
    });

    it('preserves the health result when removing the key fails', async () => {
      del.mockRejectedValueOnce(new Error('del failed'));

      await expect(service.isHealthy()).resolves.toBe(true);
      expect(jest.getTimerCount()).toBe(0);
      expect(del).toHaveBeenCalledWith(set.mock.calls[0][0]);
      expect(logError).not.toHaveBeenCalled();
    });

    it('keeps keys and timeouts independent for concurrent checks', async () => {
      let finishRead!: (value: string) => void;
      const pendingRead = new Promise<string>((resolve) => {
        finishRead = resolve;
      });
      get.mockReturnValueOnce(pendingRead);

      const first = service.isHealthy();
      const second = service.isHealthy();
      expect(jest.getTimerCount()).toBe(2);

      const [[firstKey, firstValue], [secondKey]] = set.mock.calls;
      expect(firstKey).not.toBe(secondKey);

      await expect(second).resolves.toBe(true);
      expect(jest.getTimerCount()).toBe(1);
      expect(del).toHaveBeenCalledTimes(1);
      expect(del).toHaveBeenNthCalledWith(1, secondKey);

      finishRead(firstValue);
      await expect(first).resolves.toBe(true);
      expect(jest.getTimerCount()).toBe(0);
      expect(del).toHaveBeenCalledTimes(2);
      expect(del).toHaveBeenNthCalledWith(2, firstKey);
    });

    it('allows Redis to finish after the timeout without changing the result', async () => {
      let finishRead!: (value: string) => void;
      const pendingRead = new Promise<string>((resolve) => {
        finishRead = resolve;
      });
      get.mockReturnValueOnce(pendingRead);

      const health = service.isHealthy();
      await jest.advanceTimersByTimeAsync(5000);
      await expect(health).resolves.toBe(false);

      const [[key, value]] = set.mock.calls;
      finishRead(value);
      await jest.advanceTimersByTimeAsync(0);

      await expect(health).resolves.toBe(false);
      expect(jest.getTimerCount()).toBe(0);
      expect(del).toHaveBeenCalledTimes(1);
      expect(del).toHaveBeenCalledWith(key);
      expect(logError).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalledWith(
        'Redis health check failed: timeout'
      );
    });
  });
});
