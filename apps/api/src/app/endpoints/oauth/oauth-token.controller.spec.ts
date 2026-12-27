import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';

import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';

import { OAuthTokenResponse } from './interfaces/oauth-token-response.interface';
import { OAuthTokenController } from './oauth-token.controller';
import { OAuthTokenService } from './oauth-token.service';

describe('OAuthTokenController', () => {
  let configurationService: ConfigurationService;
  let controller: OAuthTokenController;
  let mockConfig: Record<string, boolean | string>;
  let mockResponse: Partial<Response>;
  let oauthTokenService: jest.Mocked<
    Pick<OAuthTokenService, 'exchangeAuthorizationCode' | 'refreshAccessToken'>
  >;

  const sampleTokenResponse: OAuthTokenResponse = {
    access_token: 'gfoa_access',
    expires_in: 3600,
    refresh_token: 'gfor_refresh',
    scope: 'portfolio:read',
    token_type: 'Bearer'
  };

  beforeEach(() => {
    mockConfig = {
      ENABLE_FEATURE_MCP: true,
      ENABLE_FEATURE_MCP_OAUTH: true,
      ROOT_URL: 'https://ghostfol.io'
    };

    configurationService = {
      get: jest.fn((key: string) => mockConfig[key])
    } as unknown as ConfigurationService;

    oauthTokenService = {
      exchangeAuthorizationCode: jest
        .fn()
        .mockResolvedValue(sampleTokenResponse),
      refreshAccessToken: jest.fn().mockResolvedValue(sampleTokenResponse)
    };

    mockResponse = {
      setHeader: jest.fn().mockReturnThis()
    };

    controller = new OAuthTokenController(
      configurationService,
      oauthTokenService as unknown as OAuthTokenService
    );
  });

  it('throws 404 NotFoundException when MCP OAuth is disabled', async () => {
    mockConfig.ENABLE_FEATURE_MCP_OAUTH = false;

    await expect(
      controller.token(
        { grant_type: 'authorization_code' },
        mockResponse as Response
      )
    ).rejects.toThrow(NotFoundException);
  });

  it('sets Cache-Control: no-store and Pragma: no-cache and dispatches authorization_code', async () => {
    const dto = {
      client_id: 'https://client.example.com/client.json',
      code: 'code-1',
      code_verifier: 'a'.repeat(64),
      grant_type: 'authorization_code',
      redirect_uri: 'http://127.0.0.1:4321/callback'
    };

    const result = await controller.token(dto, mockResponse as Response);

    expect(result).toEqual(sampleTokenResponse);
    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-store'
    );
    expect(mockResponse.setHeader).toHaveBeenCalledWith('Pragma', 'no-cache');
    expect(oauthTokenService.exchangeAuthorizationCode).toHaveBeenCalledWith(
      dto
    );
  });

  it('dispatches refresh_token grant', async () => {
    const dto = {
      client_id: 'https://client.example.com/client.json',
      grant_type: 'refresh_token',
      refresh_token: 'gfor_old'
    };

    const result = await controller.token(dto, mockResponse as Response);

    expect(result).toEqual(sampleTokenResponse);
    expect(oauthTokenService.refreshAccessToken).toHaveBeenCalledWith(dto);
  });

  it('returns 400 invalid_request when grant_type is missing', async () => {
    try {
      await controller.token({}, mockResponse as Response);
      fail('Expected HttpException');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect((error as HttpException).getResponse()).toEqual({
        error: OAuthErrorCode.InvalidRequest,
        error_description: 'Missing required parameter: grant_type'
      });
    }
  });

  it('returns 400 unsupported_grant_type for unknown grant_type', async () => {
    try {
      await controller.token(
        { grant_type: 'client_credentials' },
        mockResponse as Response
      );
      fail('Expected HttpException');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect((error as HttpException).getResponse()).toEqual({
        error: OAuthErrorCode.UnsupportedGrantType,
        error_description:
          'Only authorization_code and refresh_token grant types are supported'
      });
    }
  });

  it('maps OAuthError(InvalidClient) to HTTP 401 with OAuth JSON payload', async () => {
    oauthTokenService.exchangeAuthorizationCode.mockRejectedValueOnce(
      new OAuthError(OAuthErrorCode.InvalidClient, 'Unknown client')
    );

    try {
      await controller.token(
        { grant_type: 'authorization_code' },
        mockResponse as Response
      );
      fail('Expected HttpException');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(
        HttpStatus.UNAUTHORIZED
      );
      expect((error as HttpException).getResponse()).toEqual({
        error: OAuthErrorCode.InvalidClient,
        error_description: 'Unknown client'
      });
    }
  });

  it('ignores an unknown parameter', async () => {
    await controller.token(
      { audience: 'x', grant_type: 'refresh_token' },
      mockResponse as Response
    );

    expect(oauthTokenService.refreshAccessToken).toHaveBeenCalledWith({
      grant_type: 'refresh_token'
    });
  });

  it('returns invalid_request for a repeated parameter', async () => {
    await expect(
      controller.token(
        { grant_type: 'refresh_token', resource: ['a', 'b'] },
        mockResponse as Response
      )
    ).rejects.toMatchObject({
      response: { error: OAuthErrorCode.InvalidRequest },
      status: HttpStatus.BAD_REQUEST
    });
  });
});
