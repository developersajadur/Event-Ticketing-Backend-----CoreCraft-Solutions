/* eslint-disable @typescript-eslint/no-explicit-any */
interface QueryOptions {
  model: {
    findMany: (args: any) => Promise<any[]>;
    count: (args: any) => Promise<number>;
  };
  where?: any;
  searchFields?: string[];
  search?: string;
  sortField?: string;
  sortOrder?: 'asc' | 'desc';
  include?: any;
  page?: number;
  limit?: number;
  softDelete?: boolean;
}

export async function PrismaQueryBuilder<T>({
  model,
  where = {},
  searchFields = [],
  search = '',
  sortField = 'createdAt',
  sortOrder = 'desc',
  include = undefined,
  page = 1,
  limit = 10,
  softDelete = false,
}: QueryOptions) {
  const skip = (page - 1) * limit;

  let searchFilter = {};
  if (search && searchFields.length > 0) {
    searchFilter = {
      OR: searchFields.map((field) => ({
        [field]: { contains: search, mode: 'insensitive' },
      })),
    };
  }

  const conditions: any[] = [where, searchFilter];
  if (softDelete) {
    conditions.unshift({ isDeleted: false });
  }

  const combinedWhere = {
    AND: conditions,
  };

  const [data, total] = await Promise.all([
    model.findMany({
      where: combinedWhere,
      orderBy: { [sortField]: sortOrder },
      include,
      skip,
      take: limit,
    }),
    model.count({ where: combinedWhere }),
  ]);

  return {
    data: data as T[],
    meta: {
      page,
      limit,
      total,
      totalPage: Math.ceil(total / limit),
    },
  };
}
