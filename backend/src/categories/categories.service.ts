
import { Injectable } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

import type { CategoryResponseDto } from './dto/category-response.dto.js';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}

  async list(
    token: string | undefined,
  ): Promise<CategoryResponseDto[]> {
    await this.auth.validateSession(token);

    const categories = await this.prisma.category.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
      },
    });

    return categories;
  }
}
