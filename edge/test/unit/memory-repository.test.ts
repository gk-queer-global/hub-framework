import { MemoryAggregateRepository } from '../../src/index.js';
import { describeRepositoryContract } from '../support/repository-contract.js';

describeRepositoryContract('MemoryAggregateRepository', () => new MemoryAggregateRepository());
