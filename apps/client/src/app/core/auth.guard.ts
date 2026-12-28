import { SettingsStorageService } from '@ghostfolio/client/services/settings-storage.service';
import { UserService } from '@ghostfolio/client/services/user/user.service';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { internalRoutes, publicRoutes } from '@ghostfolio/common/routes/routes';
import { DataService } from '@ghostfolio/ui/services';

import { inject, Service } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot
} from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { catchError, finalize, switchMap } from 'rxjs/operators';

@Service()
export class AuthGuard {
  private readonly dataService = inject(DataService);
  private readonly router = inject(Router);
  private readonly settingsStorageService = inject(SettingsStorageService);
  private readonly userService = inject(UserService);

  canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot) {
    const utmSource = route.queryParams?.utm_source;

    if (utmSource) {
      this.settingsStorageService.setSetting('utm_source', utmSource);
    }

    return new Promise<boolean>((resolve) => {
      this.userService
        .get()
        .pipe(
          catchError(() => {
            if (utmSource === 'ios') {
              this.router.navigate(publicRoutes.demo.routerLink);
              resolve(false);
              return EMPTY;
            } else if (utmSource === 'trusted-web-activity') {
              this.router.navigate(publicRoutes.register.routerLink);
              resolve(false);
              return EMPTY;
            } else if (
              Object.values(publicRoutes)
                .map(({ path }) => {
                  return `/${path}`;
                })
                .some((publicPageRoute) => {
                  const [, url] = decodeURIComponent(state.url).split('/');
                  return `/${url}` === publicPageRoute;
                })
            ) {
              resolve(true);
              return EMPTY;
            } else if (state.url !== '/start') {
              this.router.navigate(publicRoutes.start.routerLink);
              resolve(false);
              return EMPTY;
            }

            resolve(true);
            return EMPTY;
          }),
          switchMap((user) => {
            const language = document.documentElement.lang;
            const userLanguage = user?.settings?.language;

            if (
              !userLanguage ||
              language === userLanguage ||
              !hasPermission(user?.permissions, permissions.updateUserSettings)
            ) {
              return of(user);
            }

            // Persist the language of the URL and refetch the user before the
            // page is rendered
            return this.dataService.putUserSetting({ language }).pipe(
              switchMap(() => {
                return this.userService.get(true);
              }),
              catchError(() => {
                return of(user);
              })
            );
          }),
          finalize(() => {
            resolve(false);
          })
        )
        .subscribe((user) => {
          if (
            state.url.startsWith(`/${internalRoutes.home.path}`) &&
            user?.settings?.viewMode === 'ZEN'
          ) {
            this.router.navigate(internalRoutes.zen.routerLink);
            resolve(false);
            return;
          } else if (state.url.startsWith(`/${publicRoutes.start.path}`)) {
            if (user?.settings?.viewMode === 'ZEN') {
              this.router.navigate(internalRoutes.zen.routerLink);
            } else {
              this.router.navigate(internalRoutes.home.routerLink);
            }

            resolve(false);
            return;
          } else if (
            state.url.startsWith(`/${internalRoutes.zen.path}`) &&
            user?.settings?.viewMode === 'DEFAULT'
          ) {
            this.router.navigate(internalRoutes.home.routerLink);
            resolve(false);
            return;
          }

          resolve(true);
        });
    });
  }
}
