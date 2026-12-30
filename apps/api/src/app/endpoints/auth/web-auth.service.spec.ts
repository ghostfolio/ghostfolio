import { ApiService } from '@ghostfolio/api/services/api/api.service';
import { AuthDeviceService } from '@ghostfolio/api/services/auth-device/auth-device.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PortfolioSnapshotService } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthDevice } from '@prisma/client';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign
} from 'node:crypto';

import { WebAuthService } from './web-auth.service';

const DEVICE_ID = 'device-123';
const ROOT_URL = 'https://ghostfolio.test';
const USER_ID = 'user-123';

/**
 * Authenticator which always reports a counter of 0, as synced passkeys do
 */
class TestAuthenticator {
  public readonly credentialId = randomBytes(16);
  public readonly credentialPublicKey: Uint8Array<ArrayBuffer>;

  private readonly keyPair = generateKeyPairSync('ec', { namedCurve: 'P-256' });

  public constructor() {
    const { x, y } = this.keyPair.publicKey.export({ format: 'jwk' });

    this.credentialPublicKey = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(x ?? '', 'base64url'))],
        [-3, new Uint8Array(Buffer.from(y ?? '', 'base64url'))]
      ])
    );
  }

  public authenticate(challenge: string) {
    const authenticatorData = this.getAuthenticatorData(0x05);
    const clientDataJSON = this.getClientDataJSON({
      challenge,
      type: 'webauthn.get'
    });

    return this.getCredential({
      authenticatorData: authenticatorData.toString('base64url'),
      clientDataJSON: clientDataJSON.toString('base64url'),
      signature: sign(
        'sha256',
        Buffer.concat([authenticatorData, this.hash(clientDataJSON)]),
        this.keyPair.privateKey
      ).toString('base64url')
    });
  }

  public register(challenge: string) {
    const credentialIdLength = Buffer.alloc(2);
    credentialIdLength.writeUInt16BE(this.credentialId.length);

    const attestationObject = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, never>>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, never>()],
        [
          'authData',
          new Uint8Array(
            Buffer.concat([
              this.getAuthenticatorData(0x45),
              Buffer.alloc(16),
              credentialIdLength,
              this.credentialId,
              this.credentialPublicKey
            ])
          )
        ]
      ])
    );

    return this.getCredential({
      attestationObject: Buffer.from(attestationObject).toString('base64url'),
      clientDataJSON: this.getClientDataJSON({
        challenge,
        type: 'webauthn.create'
      }).toString('base64url')
    });
  }

  private getAuthenticatorData(flags: number) {
    return Buffer.concat([
      this.hash(new URL(ROOT_URL).hostname),
      Buffer.from([flags]),
      Buffer.alloc(4)
    ]);
  }

  private getClientDataJSON({
    challenge,
    type
  }: {
    challenge: string;
    type: string;
  }) {
    return Buffer.from(JSON.stringify({ challenge, type, origin: ROOT_URL }));
  }

  private getCredential<T>(response: T) {
    const id = this.credentialId.toString('base64url');

    return {
      id,
      response,
      clientExtensionResults: {},
      rawId: id,
      type: 'public-key'
    };
  }

  private hash(value: Buffer | string) {
    return createHash('sha256').update(value).digest();
  }
}

describe('WebAuthService', () => {
  let authenticator: TestAuthenticator;
  let createAuthDevice: jest.Mock;
  let user: { authChallenge: string | null; id: string };
  let webAuthService: WebAuthService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();

    authenticator = new TestAuthenticator();
    user = { authChallenge: null, id: USER_ID };

    const authDevice = {
      counter: 0,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      credentialId: Buffer.from(
        authenticator.credentialId.toString('base64url')
      ),
      credentialPublicKey: authenticator.credentialPublicKey,
      id: DEVICE_ID,
      userId: USER_ID
    } as unknown as AuthDevice;

    createAuthDevice = jest.fn().mockResolvedValue(authDevice);

    webAuthService = new WebAuthService(
      {} as ApiService,
      { get: jest.fn(() => ROOT_URL) } as unknown as ConfigurationService,
      {
        createAuthDevice,
        authDevice: jest.fn().mockResolvedValue(authDevice),
        authDevices: jest.fn().mockResolvedValue([]),
        updateAuthDevice: jest.fn()
      } as unknown as AuthDeviceService,
      { sign: jest.fn(() => 'auth-token') } as unknown as JwtService,
      {} as PortfolioSnapshotService,
      {} as RedisCacheService,
      {
        consumeAuthChallenge: jest.fn(async ({ authChallenge }) => {
          if (user.authChallenge !== authChallenge) {
            return false;
          }

          user.authChallenge = null;

          return true;
        }),
        updateUser: jest.fn(async ({ data }) => {
          Object.assign(user, data);
        }),
        user: jest.fn(async () => {
          return { ...user };
        })
      } as unknown as UserService,
      {
        get user() {
          return { ...user };
        }
      } as unknown as RequestWithUser
    );

    jest
      .spyOn(webAuthService as any, 'warmUpPortfolioSnapshot')
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('verifyAuthentication', () => {
    it('returns an auth token for a valid response', async () => {
      const { challenge } =
        await webAuthService.generateAuthenticationOptions(DEVICE_ID);

      await expect(
        webAuthService.verifyAuthentication(
          DEVICE_ID,
          authenticator.authenticate(challenge)
        )
      ).resolves.toBe('auth-token');
    });

    it('rejects a response which has already been used', async () => {
      const { challenge } =
        await webAuthService.generateAuthenticationOptions(DEVICE_ID);
      const credential = authenticator.authenticate(challenge);

      await webAuthService.verifyAuthentication(DEVICE_ID, credential);

      await expect(
        webAuthService.verifyAuthentication(DEVICE_ID, credential)
      ).rejects.toThrow();
    });

    it('accepts only one of two concurrent requests with the same response', async () => {
      const { challenge } =
        await webAuthService.generateAuthenticationOptions(DEVICE_ID);
      const credential = authenticator.authenticate(challenge);

      const results = await Promise.allSettled([
        webAuthService.verifyAuthentication(DEVICE_ID, credential),
        webAuthService.verifyAuthentication(DEVICE_ID, credential)
      ]);

      expect(
        results.filter(({ status }) => {
          return status === 'fulfilled';
        })
      ).toHaveLength(1);
    });

    it('rejects a response if no challenge has been generated', async () => {
      await expect(
        webAuthService.verifyAuthentication(
          DEVICE_ID,
          authenticator.authenticate('null')
        )
      ).rejects.toThrow();
    });

    it('accepts a new response after a failed attempt', async () => {
      await webAuthService.generateAuthenticationOptions(DEVICE_ID);

      await expect(
        webAuthService.verifyAuthentication(
          DEVICE_ID,
          authenticator.authenticate('invalid')
        )
      ).rejects.toThrow();

      const { challenge } =
        await webAuthService.generateAuthenticationOptions(DEVICE_ID);

      await expect(
        webAuthService.verifyAuthentication(
          DEVICE_ID,
          authenticator.authenticate(challenge)
        )
      ).resolves.toBe('auth-token');
    });
  });

  describe('verifyAttestation', () => {
    it('registers a device only once per challenge', async () => {
      const { challenge } = await webAuthService.generateRegistrationOptions();
      const credential = authenticator.register(challenge);

      await expect(
        webAuthService.verifyAttestation(credential)
      ).resolves.toMatchObject({ id: DEVICE_ID });

      await expect(
        webAuthService.verifyAttestation(credential)
      ).rejects.toThrow();

      expect(createAuthDevice).toHaveBeenCalledTimes(1);
    });
  });
});
