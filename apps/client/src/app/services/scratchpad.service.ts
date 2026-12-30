import { UserService } from '@ghostfolio/client/services/user/user.service';
import { DataService } from '@ghostfolio/ui/services';

import { DestroyRef, inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import ms from 'ms';
import { EMPTY, fromEvent, merge, Observable, of, Subject, timer } from 'rxjs';
import {
  catchError,
  concatMap,
  debounce,
  distinctUntilChanged,
  filter,
  finalize,
  map,
  startWith,
  switchMap,
  tap
} from 'rxjs/operators';

@Service()
export class ScratchpadService {
  private static SAVE_DELAY = ms('1 second');

  public readonly hasLoadError = signal(false);
  public readonly hasSaveError = signal(false);
  public readonly isLoaded = signal(false);

  private content = '';
  private isSaving = false;
  private savedContent: string | undefined;
  private readonly saveSubject = new Subject<{ isImmediate: boolean }>();

  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userService = inject(UserService);

  public constructor() {
    this.userService.stateChanged
      .pipe(
        map((state) => {
          return state?.user?.id;
        }),
        filter((userId) => {
          return !!userId;
        }),
        distinctUntilChanged(),
        tap(() => {
          this.reset();
        }),
        switchMap(() => {
          return this.saveSubject.pipe(
            debounce(({ isImmediate }) => {
              return isImmediate
                ? of(undefined)
                : timer(ScratchpadService.SAVE_DELAY);
            }),
            concatMap(({ isImmediate }) => {
              return this.putContent({ keepalive: isImmediate });
            })
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();

    fromEvent(document, 'visibilitychange')
      .pipe(
        filter(() => {
          return document.visibilityState === 'hidden';
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        this.saveBeforeUnload();
      });
  }

  /**
   * Gives the content now and each time the page becomes visible or the browser
   * is online again, as another device or tab can have changed the content
   */
  public getContent(): Observable<string> {
    return merge(
      fromEvent(document, 'visibilitychange'),
      fromEvent(window, 'online')
    ).pipe(
      filter(() => {
        return document.visibilityState === 'visible';
      }),
      startWith(undefined),
      switchMap(() => {
        return this.load();
      })
    );
  }

  public save() {
    this.saveSubject.next({ isImmediate: true });
  }

  public setContent(aContent: string) {
    this.content = aContent;

    this.saveSubject.next({ isImmediate: false });
  }

  private hasUnsavedContent() {
    return this.isLoaded() && this.content !== this.savedContent;
  }

  /**
   * Gives the content which is not saved yet and tries to save it again, or
   * otherwise gives the content of the API. It does not emit if the content could
   * not be loaded. isLoaded is false from the start of the request until its
   * success, so that the user cannot change an outdated content
   */
  private load(): Observable<string> {
    if (this.hasUnsavedContent()) {
      this.save();

      return of(this.content);
    }

    this.hasLoadError.set(false);
    this.isLoaded.set(false);

    return this.dataService.fetchScratchpad().pipe(
      map(({ content }) => {
        return content;
      }),
      tap((content) => {
        this.content = content;
        this.isLoaded.set(true);
        this.savedContent = content;
      }),
      catchError(() => {
        this.hasLoadError.set(true);

        return EMPTY;
      })
    );
  }

  /**
   * The saved content is unknown from the start of a request until its success,
   * as a failed request can still have changed the content in the API
   */
  private putContent({ keepalive }: { keepalive: boolean }): Observable<void> {
    if (!this.hasUnsavedContent()) {
      return EMPTY;
    }

    const content = this.content;

    this.isSaving = true;
    this.savedContent = undefined;

    return this.dataService.putScratchpad({ content }, { keepalive }).pipe(
      tap(() => {
        this.hasSaveError.set(false);
        this.savedContent = content;
      }),
      catchError(() => {
        this.hasSaveError.set(true);

        return EMPTY;
      }),
      finalize(() => {
        this.isSaving = false;
      })
    );
  }

  private reset() {
    this.content = '';
    this.hasLoadError.set(false);
    this.hasSaveError.set(false);
    this.isLoaded.set(false);
    this.isSaving = false;
    this.savedContent = undefined;
  }

  /**
   * The browser can close the page before the running request has completed,
   * hence the content is also sent outside of the queue. The save in the queue
   * remains to have the latest content win if the page stays open
   */
  private saveBeforeUnload() {
    if (this.isSaving && this.hasUnsavedContent()) {
      this.dataService
        .putScratchpad({ content: this.content }, { keepalive: true })
        .pipe(
          catchError(() => {
            return EMPTY;
          })
        )
        .subscribe();
    }

    this.save();
  }
}
