import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { GatherSymbolDto } from './gather-symbol.dto';

const validationPipe = new ValidationPipe({
  forbidNonWhitelisted: true,
  transform: true,
  whitelist: true
});

function validate(query: object): Promise<GatherSymbolDto> {
  return validationPipe.transform(query, {
    metatype: GatherSymbolDto,
    type: 'query'
  });
}

describe('GatherSymbolDto', () => {
  it('accepts a missing range', async () => {
    const dto = await validate({});

    expect(dto).toBeInstanceOf(GatherSymbolDto);
    expect(dto.range).toBeUndefined();
  });

  it('accepts a named date range', async () => {
    await expect(validate({ range: 'ytd' })).resolves.toEqual(
      expect.objectContaining({ range: 'ytd' })
    );
  });

  it('accepts a calendar year', async () => {
    await expect(validate({ range: '2024' })).resolves.toEqual(
      expect.objectContaining({ range: '2024' })
    );
  });

  it('refuses an unknown date range', async () => {
    await expect(validate({ range: 'foo' })).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it('refuses an unknown property', async () => {
    await expect(
      validate({ extra: true, range: 'max' })
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
