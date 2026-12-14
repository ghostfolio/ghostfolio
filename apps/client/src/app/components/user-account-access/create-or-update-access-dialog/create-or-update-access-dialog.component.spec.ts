import { UserService } from '@ghostfolio/client/services/user/user.service';
import { permissions } from '@ghostfolio/common/permissions';
import { NotificationService } from '@ghostfolio/ui/notifications';
import { DataService } from '@ghostfolio/ui/services';

import { TestBed } from '@angular/core/testing';
import { MatNativeDateModule } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';

import { GfCreateOrUpdateAccessDialogComponent } from './create-or-update-access-dialog.component';

describe('GfCreateOrUpdateAccessDialogComponent', () => {
  function createComponent(access: Record<string, any>) {
    TestBed.configureTestingModule({
      imports: [GfCreateOrUpdateAccessDialogComponent, MatNativeDateModule],
      providers: [
        {
          provide: DataService,
          useValue: {
            fetchInfo: jest.fn().mockReturnValue({
              globalPermissions: [permissions.enableMcp]
            }),
            fetchPortfolioHoldings: jest
              .fn()
              .mockReturnValue(of({ holdings: [] }))
          }
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { access }
        },
        {
          provide: MatDialogRef,
          useValue: { close: jest.fn() }
        },
        {
          provide: NotificationService,
          useValue: { alert: jest.fn() }
        },
        {
          provide: UserService,
          useValue: {
            get: jest.fn().mockReturnValue(
              of({
                accounts: [],
                settings: { isExperimentalFeatures: true },
                tags: []
              })
            )
          }
        }
      ]
    });

    const fixture = TestBed.createComponent(
      GfCreateOrUpdateAccessDialogComponent
    );
    fixture.detectChanges();

    return fixture.componentInstance;
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows static MCP details for non-OAuth MCP accesses', () => {
    const component = createComponent({
      alias: 'Static MCP Token',
      expiresAt: '2099-01-01T00:00:00.000Z',
      id: 'access-uuid-1',
      scopes: [],
      settings: {},
      type: 'MCP'
    });

    expect((component as any).showMcpDetails).toBe(true);
  });

  it('hides static MCP details for OAuth-created MCP accesses', () => {
    const component = createComponent({
      alias: 'OAuth MCP Client',
      expiresAt: '2099-01-01T00:00:00.000Z',
      id: 'access-uuid-2',
      scopes: [],
      settings: {
        oauth: { clientId: 'https://client.example.com/client.json' }
      },
      type: 'MCP'
    });

    expect((component as any).showMcpDetails).toBe(false);
  });
});
