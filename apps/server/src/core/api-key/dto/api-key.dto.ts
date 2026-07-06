import { IsBoolean, IsDateString, IsOptional, IsString } from 'class-validator';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';

export class ApiKeyPaginationDto extends PaginationOptions {
  @IsOptional()
  @IsBoolean()
  adminView: boolean;
}

export class CreateApiKeyDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export class UpdateApiKeyDto {
  @IsString()
  apiKeyId: string;

  @IsString()
  name: string;
}

export class ApiKeyIdDto {
  @IsString()
  apiKeyId: string;
}
