import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "./prisma.service.js";

describe("PrismaService", () => {
  let service: PrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrismaService,
        {
          provide: ConfigService,
          useValue: { get: () => "postgresql://u:p@localhost:5432/test" },
        },
      ],
    }).compile();

    service = module.get(PrismaService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });
});
