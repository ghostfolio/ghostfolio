/**
 * @jest-environment <rootDir>/jest-environment-tz.js
 * @jest-environment-options {"timeZone": "America/New_York"}
 */
import { DATE_FORMAT } from '@ghostfolio/common/helper';

import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { format } from 'date-fns';

import { DataService } from './data.service';

describe('DataService in a time zone behind UTC', () => {
  let dataService: DataService;
  let httpTestingController: HttpTestingController;

  const allTimeHigh = {
    date: '2026-01-01T00:00:00.000Z',
    performancePercent: -0.1
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });

    dataService = TestBed.inject(DataService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTestingController.verify();
  });

  it('should preserve the calendar date of the all time high in benchmarks', () => {
    let date: Date;

    dataService.fetchBenchmarks().subscribe(({ benchmarks }) => {
      date = benchmarks[0].performances.allTimeHigh.date;
    });

    httpTestingController
      .expectOne('/api/v1/benchmarks')
      .flush({ benchmarks: [{ performances: { allTimeHigh } }] });

    expect(format(date, DATE_FORMAT)).toEqual('2026-01-01');
  });

  it('should preserve the calendar date of the all time high in the watchlist', () => {
    let date: Date;

    dataService.fetchWatchlist().subscribe(({ watchlist }) => {
      date = watchlist[0].performances.allTimeHigh.date;
    });

    httpTestingController
      .expectOne('/api/v1/watchlist')
      .flush({ watchlist: [{ performances: { allTimeHigh } }] });

    expect(format(date, DATE_FORMAT)).toEqual('2026-01-01');
  });
});
