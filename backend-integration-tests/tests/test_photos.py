"""
Integration tests for calculation photo attachments.

  POST   /user/calc-photos/{calculationId}              upload (multipart, JWT + license)
  GET    /user/calc-photos/{calculationId}              list
  DELETE /user/calc-photos/{calculationId}/{photoId}    delete (revokes the permalink)
  GET    /public/photos/{token}                         permalink, NO auth: the URL is the secret

Every test uses a fresh calculationId, so tests are independent and safe under xdist.
"""
import uuid

import httpx
import pytest

MAX_PHOTOS = 15
MAX_PHOTO_BYTES = 10 * 1024 * 1024

# Only the magic bytes matter to the backend: it sniffs, it does not decode.
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 200

SAVE_PAYLOAD = {
    "car": {
        "make": "volkswagen",
        "model": "golf",
        "year": "2020",
        "carClass": "B",
        "bodyType": "sedan",
        "licensePlate": "AA1234BB",
        "vin": None,
        "notes": "photos integration test",
        "storeFileName": None,
    },
    "calculations": {"total": 1},
}


def new_calc_id() -> str:
    return str(uuid.uuid4())


def public_path(photo: dict) -> str:
    """The photo's permalink relative to the client's /api/v1 base URL."""
    assert photo["url"].startswith("/api/v1/public/photos/")
    return photo["url"].removeprefix("/api/v1")


async def upload(
    client: httpx.AsyncClient,
    calc_id: str,
    data: bytes = JPEG,
    name: str = "IMG_0001.jpg",
    content_type: str = "image/jpeg",
    store_file_name: str | None = None,
) -> httpx.Response:
    return await client.post(
        f"/user/calc-photos/{calc_id}",
        files={"file": (name, data, content_type)},
        data={"storeFileName": store_file_name} if store_file_name else None,
    )


async def list_photos(client: httpx.AsyncClient, calc_id: str) -> dict:
    response = await client.get(f"/user/calc-photos/{calc_id}")
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.calc
@pytest.mark.integration
class TestPhotoLifecycle:
    async def test_unknown_calculation_has_no_photos(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        listing = await list_photos(licensed_client, new_calc_id())
        assert listing["photos"] == []
        assert listing["max"] == MAX_PHOTOS
        assert listing["saved"] is False

    async def test_upload_list_delete_round_trip(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        response = await upload(licensed_client, calc_id, JPEG, "IMG_0001.jpg")
        assert response.status_code == 201, response.text
        photo = response.json()
        assert len(photo["id"]) == 64 and all(c in "0123456789abcdef" for c in photo["id"])
        assert photo["fileName"] == "IMG_0001.jpg"
        assert photo["contentType"] == "image/jpeg"
        assert photo["size"] == len(JPEG)
        assert photo["partName"] is None  # reserved for per-part assignment
        assert photo["url"] == f"/api/v1/public/photos/{photo['id']}"

        listing = await list_photos(licensed_client, calc_id)
        assert [p["id"] for p in listing["photos"]] == [photo["id"]]

        deleted = await licensed_client.delete(f"/user/calc-photos/{calc_id}/{photo['id']}")
        assert deleted.status_code == 204
        assert (await list_photos(licensed_client, calc_id))["photos"] == []

        again = await licensed_client.delete(f"/user/calc-photos/{calc_id}/{photo['id']}")
        assert again.status_code == 404

    @pytest.mark.parametrize(
        "data,content_type,expected",
        [(JPEG, "image/jpeg", "image/jpeg"), (PNG, "image/png", "image/png"), (WEBP, "image/webp", "image/webp")],
    )
    async def test_supported_formats(
        self, licensed_client: httpx.AsyncClient, backend_health_check, data, content_type, expected
    ):
        # The stored type comes from the bytes, not from the client-declared type.
        response = await upload(licensed_client, new_calc_id(), data, "x.bin", "application/octet-stream")
        assert response.status_code == 201, response.text
        assert response.json()["contentType"] == expected

    async def test_original_file_name_is_sanitized(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        response = await upload(licensed_client, new_calc_id(), JPEG, "..\\..\\evil/../name.jpg")
        assert response.status_code == 201
        assert response.json()["fileName"] == "name.jpg"


@pytest.mark.calc
@pytest.mark.integration
class TestPhotoValidation:
    async def test_sixteenth_photo_is_rejected(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        for i in range(MAX_PHOTOS):
            response = await upload(licensed_client, calc_id, JPEG, f"{i}.jpg")
            assert response.status_code == 201, f"photo {i}: {response.text}"
        response = await upload(licensed_client, calc_id, JPEG, "16.jpg")
        assert response.status_code == 409
        assert len((await list_photos(licensed_client, calc_id))["photos"]) == MAX_PHOTOS

        # Deleting one frees a slot.
        first = (await list_photos(licensed_client, calc_id))["photos"][0]
        assert (await licensed_client.delete(f"/user/calc-photos/{calc_id}/{first['id']}")).status_code == 204
        assert (await upload(licensed_client, calc_id, PNG, "again.png")).status_code == 201

    @pytest.mark.parametrize(
        "data",
        [
            b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>",
            b"<html><script>alert(1)</script></html>",
            b"GIF89a" + b"\x00" * 50,
            b"just some text",
        ],
    )
    async def test_non_image_is_rejected(
        self, licensed_client: httpx.AsyncClient, backend_health_check, data
    ):
        # Even with a lying Content-Type and file name.
        response = await upload(licensed_client, new_calc_id(), data, "photo.jpg", "image/jpeg")
        assert response.status_code == 415
        assert "message" in response.json()

    async def test_empty_file_is_rejected(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        assert (await upload(licensed_client, new_calc_id(), b"")).status_code == 400

    async def test_missing_file_field_is_rejected(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        response = await licensed_client.post(
            f"/user/calc-photos/{new_calc_id()}", files={"other": ("a.jpg", JPEG, "image/jpeg")}
        )
        assert response.status_code == 400

    async def test_oversize_photo_is_rejected(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        # One byte over the per-photo limit, but within the request body limit.
        too_big = JPEG + b"\x00" * (MAX_PHOTO_BYTES - len(JPEG) + 1)
        assert (await upload(licensed_client, calc_id, too_big)).status_code == 413
        assert (await list_photos(licensed_client, calc_id))["photos"] == []

        # Exactly at the limit is fine (phone photos above axum's 2 MiB default must work).
        at_limit = JPEG + b"\x00" * (MAX_PHOTO_BYTES - len(JPEG))
        assert (await upload(licensed_client, calc_id, at_limit)).status_code == 201

    @pytest.mark.parametrize("bad_id", ["short", "has.dot.in.it.1234", "has%20space-1234", "a" * 129])
    async def test_invalid_calculation_id_is_rejected(
        self, licensed_client: httpx.AsyncClient, backend_health_check, bad_id
    ):
        assert (await licensed_client.get(f"/user/calc-photos/{bad_id}")).status_code == 400
        assert (await upload(licensed_client, bad_id)).status_code == 400

    async def test_delete_with_malformed_photo_id_is_404(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        assert (await upload(licensed_client, calc_id)).status_code == 201
        for bad in ["nope", "../manifest.json", "A" * 64]:
            response = await licensed_client.delete(f"/user/calc-photos/{calc_id}/{bad}")
            assert response.status_code in (404, 405), bad


@pytest.mark.calc
@pytest.mark.integration
class TestPublicPermalink:
    async def test_permalink_serves_bytes_without_auth(
        self,
        licensed_client: httpx.AsyncClient,
        http_client: httpx.AsyncClient,  # no Authorization header
        backend_health_check,
    ):
        photo = (await upload(licensed_client, new_calc_id(), PNG, "a.png")).json()
        response = await http_client.get(public_path(photo))
        assert response.status_code == 200
        assert response.content == PNG
        h = response.headers
        assert h["content-type"] == "image/png"
        assert h["content-disposition"] == "inline"
        assert h["x-content-type-options"] == "nosniff"
        assert h["referrer-policy"] == "no-referrer"
        assert "noindex" in h["x-robots-tag"]
        assert "max-age" in h["cache-control"]

    async def test_deleting_a_photo_revokes_its_link(
        self,
        licensed_client: httpx.AsyncClient,
        http_client: httpx.AsyncClient,
        backend_health_check,
    ):
        calc_id = new_calc_id()
        photo = (await upload(licensed_client, calc_id)).json()
        assert (await http_client.get(public_path(photo))).status_code == 200
        assert (await licensed_client.delete(f"/user/calc-photos/{calc_id}/{photo['id']}")).status_code == 204
        assert (await http_client.get(public_path(photo))).status_code == 404

    @pytest.mark.parametrize(
        "token",
        [
            "0" * 64,  # well-formed but unknown
            "f" * 63,  # wrong length
            "G" * 64,  # not hex
            "..%2F..%2Fetc%2Fpasswd",
            "manifest.json",
        ],
    )
    async def test_unknown_or_malformed_token_is_404(
        self, http_client: httpx.AsyncClient, backend_health_check, token
    ):
        response = await http_client.get(f"/public/photos/{token}")
        assert response.status_code == 404
        assert response.content in (b"", b"API endpoint not found")  # same answer for every failure

    async def test_photos_of_one_calculation_do_not_leak_into_another(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_a, calc_b = new_calc_id(), new_calc_id()
        photo = (await upload(licensed_client, calc_a)).json()
        assert (await list_photos(licensed_client, calc_b))["photos"] == []
        # The right photo id under the wrong calculation is not found.
        assert (await licensed_client.delete(f"/user/calc-photos/{calc_b}/{photo['id']}")).status_code == 404
        assert len((await list_photos(licensed_client, calc_a))["photos"]) == 1


@pytest.mark.calc
@pytest.mark.integration
class TestPhotoAccessControl:
    async def test_upload_requires_authentication(
        self, http_client: httpx.AsyncClient, backend_health_check
    ):
        assert (await upload(http_client, new_calc_id())).status_code == 401
        assert (await http_client.get(f"/user/calc-photos/{new_calc_id()}")).status_code == 401

    async def test_upload_requires_a_license(
        self, http_client: httpx.AsyncClient, backend_health_check
    ):
        email = f"nolicense_photos_{uuid.uuid4().hex[:12]}@example.com"
        password = "testpassword123"
        registered = await http_client.post(
            "/register", json={"email": email, "password": password, "company_name": "No License Co"}
        )
        assert registered.status_code in (200, 201)
        token = (await http_client.post("/login", json={"email": email, "password": password})).json()["token"]
        response = await http_client.post(
            f"/user/calc-photos/{new_calc_id()}",
            files={"file": ("a.jpg", JPEG, "image/jpeg")},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 403

    async def test_users_cannot_see_or_delete_each_others_photos(
        self,
        licensed_client: httpx.AsyncClient,  # test_user
        seed_authenticated_client: httpx.AsyncClient,  # user1
        backend_health_check,
    ):
        calc_id = new_calc_id()
        photo = (await upload(licensed_client, calc_id)).json()

        # Same calculationId, different account: an empty, separate photo space.
        assert (await list_photos(seed_authenticated_client, calc_id))["photos"] == []
        other = await seed_authenticated_client.delete(f"/user/calc-photos/{calc_id}/{photo['id']}")
        assert other.status_code == 404
        # The owner's photo is untouched, and the other user's uploads don't count toward its cap.
        assert len((await list_photos(licensed_client, calc_id))["photos"]) == 1
        assert (await upload(seed_authenticated_client, calc_id)).status_code == 201
        assert len((await list_photos(licensed_client, calc_id))["photos"]) == 1

        # The permalink works for anyone who holds it, even a different logged-in user.
        assert (await seed_authenticated_client.get(public_path(photo))).status_code == 200


@pytest.mark.calc
@pytest.mark.integration
class TestPhotosAndSavedCalculation:
    async def test_saving_the_calculation_marks_photos_saved(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        assert (await upload(licensed_client, calc_id)).status_code == 201
        assert (await list_photos(licensed_client, calc_id))["saved"] is False

        saved = await licensed_client.post(
            "/user/calculationstore", json={**SAVE_PAYLOAD, "calculationId": calc_id}
        )
        assert saved.status_code == 200, saved.text
        assert (await list_photos(licensed_client, calc_id))["saved"] is True

    async def test_saving_with_an_unrelated_calculation_id_is_harmless(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        assert (await upload(licensed_client, calc_id)).status_code == 201
        # No photo set exists for this id, and a malformed id must not break saving either.
        for other in (new_calc_id(), "x", "../../etc"):
            saved = await licensed_client.post(
                "/user/calculationstore", json={**SAVE_PAYLOAD, "calculationId": other}
            )
            assert saved.status_code == 200, saved.text
        assert (await list_photos(licensed_client, calc_id))["saved"] is False

    async def test_upload_after_save_with_store_file_name_is_saved(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        saved = await licensed_client.post(
            "/user/calculationstore", json={**SAVE_PAYLOAD, "calculationId": calc_id}
        )
        assert saved.status_code == 200, saved.text
        file_name = saved.json()["saved_file_path"]

        # The client passes the saved file name, so a set created after the save is linked at once.
        assert (await upload(licensed_client, calc_id, store_file_name=file_name)).status_code == 201
        assert (await list_photos(licensed_client, calc_id))["saved"] is True

    async def test_bogus_store_file_name_does_not_mark_saved(
        self, licensed_client: httpx.AsyncClient, backend_health_check
    ):
        calc_id = new_calc_id()
        for bogus in ("does-not-exist.json", "../../etc/passwd"):
            assert (await upload(licensed_client, calc_id, store_file_name=bogus)).status_code == 201
        assert (await list_photos(licensed_client, calc_id))["saved"] is False
