import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { McpService } from './mcp.service';

type JsonRpcRequest = {
  id?: string | number | null;
  jsonrpc?: string;
  method?: string;
  params?: Record<string, any>;
};

@UseGuards(JwtAuthGuard)
@Controller('mcp')
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @HttpCode(HttpStatus.OK)
  @Post()
  async handle(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() body: JsonRpcRequest,
  ) {
    const id = body?.id ?? null;

    switch (body?.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: body.params?.protocolVersion ?? '2024-11-05',
            serverInfo: {
              name: 'HBC-Doc',
              version: '0.70.3-hbc',
            },
            capabilities: {
              tools: {},
            },
          },
        };
      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: this.mcpService.listTools(),
          },
        };
      case 'tools/call':
        try {
          const result = await this.mcpService.callTool(
            user,
            workspace,
            body.params?.name,
            body.params?.arguments ?? {},
          );
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(result, null, 2),
                },
              ],
            },
          };
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Tool execution failed';
          return this.error(id, -32000, message);
        }
      default:
        return this.error(id, -32601, 'Method not found');
    }
  }

  private error(id: string | number | null, code: number, message: string) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code, message },
    };
  }
}
