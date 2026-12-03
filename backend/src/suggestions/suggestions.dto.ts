import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class SuggestionSettingsDto {
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(90)
  coverageDays: number = 7;

  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? Number(value) : value,
  )
  @IsInt()
  @Min(0)
  @Max(60)
  leadDays: number = 2;

  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? Number(value) : value,
  )
  @IsInt()
  @Min(0)
  @Max(100)
  safetyPercent: number = 20;
}
