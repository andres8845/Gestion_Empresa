import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNumber, Max, Min } from 'class-validator';

export class CloseCashDto {
  @ApiProperty({
    example: 1,
    minimum: 1,
    description:
      'Caja que el usuario está cerrando; impide cerrar otra sesión desde una pantalla antigua.',
  })
  @IsInt()
  @Min(1)
  sessionId!: number;

  @ApiProperty({ example: 560, minimum: 0, maximum: 1000000 })
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000000)
  actualAmount!: number;
}
