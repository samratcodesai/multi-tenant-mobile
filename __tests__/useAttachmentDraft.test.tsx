import React from 'react'
import ReactTestRenderer from 'react-test-renderer'
import { pick, types } from '@react-native-documents/picker'
import type { DocumentPickerResponse } from '@react-native-documents/picker'
import { useAttachmentDraft } from '../src/hooks/useAttachmentDraft'
import { request } from '../src/lib/http'

jest.mock('../src/stores/authStore', () => ({
  useAuthStore: (selector: (state: { token: string }) => unknown) => selector({ token: 'test-token' }),
}))
jest.mock('../src/lib/http', () => ({
  ...jest.requireActual('../src/lib/http'),
  request: jest.fn(),
}))

afterEach(() => {
  jest.clearAllMocks()
  jest.restoreAllMocks()
})

test.each([
  { platform: 'iOS', fileType: 'public.item' as const, uri: 'file:///tmp/photo.png' },
  { platform: 'Android', fileType: '*/*' as const, uri: 'content://documents/photo.png' },
])('selects and uploads an attachment with the $platform picker filter', async ({ fileType, uri }) => {
  jest.replaceProperty(types, 'allFiles', fileType)
  const file: DocumentPickerResponse = {
    uri,
    name: 'photo.png',
    type: 'image/png',
    nativeType: fileType === 'public.item' ? 'public.png' : 'image/png',
    size: 10,
    error: null,
    isVirtual: false,
    convertibleToMimeTypes: null,
    hasRequestedType: true,
  }
  const saved = { id: '11111111-1111-4111-8111-111111111111', name: 'photo.png', mime: 'image/png', size: 10 }
  jest.mocked(pick).mockResolvedValue([file])
  jest.mocked(request).mockResolvedValue(saved)

  let draft: ReturnType<typeof useAttachmentDraft> | undefined
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined
  function Harness() {
    draft = useAttachmentDraft('dm', '22222222-2222-4222-8222-222222222222')
    return null
  }

  try {
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<Harness />)
    })
    await ReactTestRenderer.act(async () => {
      await draft!.select()
    })

    expect(pick).toHaveBeenCalledWith({ allowMultiSelection: true, type: [fileType] })
    expect(request).toHaveBeenCalledWith(
      '/attachments?kind=dm&conversationId=22222222-2222-4222-8222-222222222222',
      'test-token',
      expect.objectContaining({ method: 'POST', form: expect.any(FormData) }),
    )
    expect(draft!.attachments).toEqual([saved])
    expect(draft!.blocked).toBe(false)
    expect(draft!.error).toBeNull()
  } finally {
    await ReactTestRenderer.act(async () => renderer?.unmount())
  }
})
