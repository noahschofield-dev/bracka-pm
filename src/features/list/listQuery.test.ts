import { describe, expect, it } from 'vitest'
import { EMPTY_LIST_QUERY, isFiltered, parseListQuery, serializeListQuery } from './listQuery'

const parse = (qs: string) => parseListQuery(new URLSearchParams(qs))

describe('listQuery', () => {
  it('E20: parses every parameter and round-trips', () => {
    const q = parse(
      '?q= login &type=t1&status=todo&status=done&assignee=me&priority=high&label=Front%20end&label=a,b&due=week&sort=dueDate&dir=desc',
    )
    expect(q).toEqual({
      q: 'login',
      types: ['t1'],
      statuses: ['todo', 'done'],
      assignees: ['me'],
      priorities: ['high'],
      labels: ['Front end', 'a,b'],
      due: 'week',
      sort: 'dueDate',
      dir: 'desc',
    })
    expect(parseListQuery(serializeListQuery(q))).toEqual(q)
  })

  it('E20: serializes in a fixed order with repeated parameters', () => {
    const out = serializeListQuery({
      ...EMPTY_LIST_QUERY,
      q: 'x',
      statuses: ['todo', 'done'],
      labels: ['Front end'],
      sort: 'key',
      dir: 'desc',
    })
    expect(out.toString()).toBe('q=x&status=todo&status=done&label=Front+end&sort=key&dir=desc')
  })

  it('E21: unknown values are dropped', () => {
    const q = parse('status=blocked&priority=x&due=soon&sort=labels&dir=up')
    expect(q).toEqual(EMPTY_LIST_QUERY)
    expect(parse('sort=nope').sort).toBeNull()
  })

  it('E21: dir without sort serializes as nothing, and a 300-character q is cut to 200', () => {
    expect(serializeListQuery({ ...EMPTY_LIST_QUERY, dir: 'desc' }).toString()).toBe('')
    expect(parse('dir=desc').dir).toBe('asc')
    expect(parse(`q=${'a'.repeat(300)}`).q).toHaveLength(200)
  })

  it('E22: the empty query serializes to nothing, and duplicates collapse', () => {
    expect(serializeListQuery(EMPTY_LIST_QUERY).toString()).toBe('')
    const out = serializeListQuery({ ...EMPTY_LIST_QUERY, labels: ['A', 'a'] })
    expect(out.getAll('label')).toEqual(['A'])
    expect(serializeListQuery({ ...EMPTY_LIST_QUERY, statuses: ['todo', 'todo'] }).getAll('status')).toEqual(['todo'])
  })

  it('E23: isFiltered is true for q, any filter or due, but not for a sort', () => {
    expect(isFiltered(EMPTY_LIST_QUERY)).toBe(false)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, sort: 'key', dir: 'desc' })).toBe(false)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, q: 'a' })).toBe(true)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, types: ['t'] })).toBe(true)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, statuses: ['todo'] })).toBe(true)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, assignees: ['me'] })).toBe(true)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, priorities: ['low'] })).toBe(true)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, labels: ['a'] })).toBe(true)
    expect(isFiltered({ ...EMPTY_LIST_QUERY, due: 'overdue' })).toBe(true)
  })
})
