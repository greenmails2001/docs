import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../../common/helpers/types/permission';

export class LdapDirectorySearchDto {
  @MinLength(2)
  @MaxLength(80)
  @IsString()
  query: string;

  @IsOptional()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ProvisionLdapMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  usernames: string[];

  @IsEnum(UserRole)
  role: UserRole;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(25)
  @IsUUID('all', { each: true })
  groupIds?: string[];
}
