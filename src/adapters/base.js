/**
 * Base contract for Project Harness Source-of-Truth adapters.
 *
 * Every adapter normalizes work items into the unified Project Harness model:
 * - title       (string)
 * - description (string)
 * - assignee    (string)
 * - status      (enum: feature/pbi -> backlog|planned|in_progress|review|done;
 *                      task        -> todo|in_progress|blocked|done)
 * - team        (string)
 * - iteration   (string — sprint or iteration name)
 * - priority    (enum: low|medium|high|critical)
 */
export class SourceOfTruthAdapter {
  constructor({ type, label, configured = true } = {}) {
    this.type = type;
    this.label = label;
    this.configured = configured;
  }

  getMetadata() {
    return {
      type: this.type,
      label: this.label,
      configured: this.configured,
      capabilities: {
        create: true,
        update: true,
        delete: true,
        optionSearch: true,
        fields: ['title', 'description', 'assignee', 'status', 'team', 'iteration'],
        optionFields: ['assignee', 'team', 'iteration', 'status', 'priority'],
      },
    };
  }

  async searchOptions({ field, query = '', kind = '', id = '' } = {}) {
    throw new Error(`${this.constructor.name} must implement searchOptions(${field})`);
  }

  async getTree(_filters) {
    throw new Error(`${this.constructor.name} must implement getTree()`);
  }

  async listFeatures() {
    throw new Error(`${this.constructor.name} must implement listFeatures()`);
  }

  async getFeature(_id) {
    throw new Error(`${this.constructor.name} must implement getFeature()`);
  }

  async createFeature(_data) {
    throw new Error(`${this.constructor.name} must implement createFeature()`);
  }

  async updateFeature(_id, _data) {
    throw new Error(`${this.constructor.name} must implement updateFeature()`);
  }

  async deleteFeature(_id) {
    throw new Error(`${this.constructor.name} must implement deleteFeature()`);
  }

  async listPbis(_options) {
    throw new Error(`${this.constructor.name} must implement listPbis()`);
  }

  async getPbi(_id) {
    throw new Error(`${this.constructor.name} must implement getPbi()`);
  }

  async createPbi(_data) {
    throw new Error(`${this.constructor.name} must implement createPbi()`);
  }

  async updatePbi(_id, _data) {
    throw new Error(`${this.constructor.name} must implement updatePbi()`);
  }

  async deletePbi(_id) {
    throw new Error(`${this.constructor.name} must implement deletePbi()`);
  }

  async listTasks(_options) {
    throw new Error(`${this.constructor.name} must implement listTasks()`);
  }

  async getTask(_id) {
    throw new Error(`${this.constructor.name} must implement getTask()`);
  }

  async createTask(_data) {
    throw new Error(`${this.constructor.name} must implement createTask()`);
  }

  async updateTask(_id, _data) {
    throw new Error(`${this.constructor.name} must implement updateTask()`);
  }

  async deleteTask(_id) {
    throw new Error(`${this.constructor.name} must implement deleteTask()`);
  }

  async listComments(_kind, _id) {
    return [];
  }

  async addComment(_kind, _id, _body) {
    throw new Error(`${this.constructor.name} does not support adding comments.`);
  }

  async listIssueLinks(_kind, _id) {
    return [];
  }

  async addIssueLink(_kind, _id, _data) {
    throw new Error(`${this.constructor.name} does not support creating issue links.`);
  }

  async removeIssueLink(_kind, _id, _linkId) {
    throw new Error(`${this.constructor.name} does not support deleting issue links.`);
  }

  async close() {
    // Optional cleanup hook
  }
}
