import { SYMBOL_MAXIMUM_LENGTH } from '@ghostfolio/common/config';

import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { AddBenchmarkDto } from './add-benchmark.dto';

const validationPipe = new ValidationPipe({
  forbidNonWhitelisted: true,
  transform: true,
  whitelist: true
});

function validate(body: object) {
  return validationPipe.transform(body, {
    metatype: AddBenchmarkDto,
    type: 'body'
  });
}

describe('AddBenchmarkDto', () => {
  it('accepts a valid data source and symbol', async () => {
    await expect(
      validate({ dataSource: 'YAHOO', symbol: 'AAPL' })
    ).resolves.toBeInstanceOf(AddBenchmarkDto);
  });

  it('refuses an invalid data source', async () => {
    await expect(
      validate({ dataSource: 'NOT_REAL', symbol: 'AAPL' })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a missing data source', async () => {
    await expect(validate({ symbol: 'AAPL' })).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it('refuses a symbol which is not a string', async () => {
    await expect(
      validate({ dataSource: 'YAHOO', symbol: 123 })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a symbol which exceeds the maximum length', async () => {
    await expect(
      validate({
        dataSource: 'YAHOO',
        symbol: 'A'.repeat(SYMBOL_MAXIMUM_LENGTH + 1)
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an unknown property', async () => {
    await expect(
      validate({ dataSource: 'YAHOO', extra: true, symbol: 'AAPL' })
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
