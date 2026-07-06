import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsIn,
  IsInt,
  Min,
  Max,
  MaxLength,
  Matches,
} from 'class-validator';

export class CreatePageAttributeDto {
  @IsNotEmpty()
  @IsString()
  pageId: string;

  @IsNotEmpty()
  @IsIn(['label', 'relation'])
  type: 'label' | 'relation';

  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  @Matches(/^[a-zA-Z0-9_-]+$/, {
    message: 'name must contain only alphanumeric, underscore, or hyphen characters',
  })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  value?: string;

  @IsOptional()
  @IsBoolean()
  isInheritable?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  position?: string;
}

export class UpdatePageAttributeDto {
  @IsNotEmpty()
  @IsString()
  attributeId: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^[a-zA-Z0-9_-]+$/, {
    message: 'name must contain only alphanumeric, underscore, or hyphen characters',
  })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  value?: string;

  @IsOptional()
  @IsBoolean()
  isInheritable?: boolean;

  @IsOptional()
  @IsString()
  position?: string;
}

export class DeletePageAttributeDto {
  @IsNotEmpty()
  @IsString()
  attributeId: string;
}

export class ListPageAttributesDto {
  @IsNotEmpty()
  @IsString()
  pageId: string;

  @IsOptional()
  @IsBoolean()
  includeInherited?: boolean;
}

export class SearchPageAttributesDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  value?: string;

  @IsOptional()
  @IsString()
  spaceId?: string;
}

export class RelationGraphDto {
  @IsNotEmpty()
  @IsString()
  pageId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  maxDepth?: number;

  @IsOptional()
  @IsBoolean()
  includeBacklinks?: boolean;
}
