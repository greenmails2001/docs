import { IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class ClonePageDto {
  @IsNotEmpty()
  @IsString()
  pageId: string;

  @IsOptional()
  @IsString()
  parentPageId?: string;

  @IsOptional()
  @IsString()
  spaceId?: string;

  @IsOptional()
  @IsString()
  position?: string;
}

export class UnclonePageDto {
  @IsNotEmpty()
  @IsString()
  cloneId: string;
}

export class ListLocationsDto {
  @IsNotEmpty()
  @IsString()
  pageId: string;
}
