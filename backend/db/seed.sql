INSERT INTO rooms (slug,name,type,location,description,price_per_night,max_guests,beds,area_m2,amenities,image_url) VALUES
('phong-nui-som','Phòng Núi Sớm','Phòng đôi','Đà Lạt, Lâm Đồng','Cửa kính mở ra thung lũng sương mù, ban công gỗ để uống cà phê buổi sáng. Giường đôi với chăn gối linen ấm áp.',850000,2,1,28,ARRAY['Wifi','Ban công','Điều hòa','Bữa sáng','Bếp nhỏ'],'/images/hero.png'),
('nha-go-suong','Nhà Gỗ Sương','Nhà nguyên căn','Sa Pa, Lào Cai','Nhà gỗ hai tầng nhìn ra ruộng bậc thang, phù hợp nhóm bạn hoặc gia đình nhỏ.',1650000,5,3,60,ARRAY['Wifi','Ban công','Bếp','Bãi đỗ xe','Lò sưởi','BBQ'],'/images/hero.png'),
('phong-cu-vang','Phòng Cú Vàng','Phòng đôi','Hội An, Quảng Nam','Phòng ấm màu đất nung, cách phố cổ 5 phút đi xe đạp. Có xe đạp miễn phí cho khách.',720000,2,1,24,ARRAY['Wifi','Điều hòa','Bữa sáng','Xe đạp'],'/images/hero.png'),
('studio-vuon-xanh','Studio Vườn Xanh','Studio','Đà Lạt, Lâm Đồng','Studio có vườn riêng, bếp nhỏ và góc đọc sách yên tĩnh.',990000,3,2,35,ARRAY['Wifi','Bếp nhỏ','Điều hòa','Sân vườn','Bãi đỗ xe'],'/images/hero.png'),
('phong-dem-sao','Phòng Đêm Sao','Phòng gia đình','Mộc Châu, Sơn La','Giường lớn và giường tầng, cửa sổ rộng ngắm sao, phù hợp gia đình có trẻ nhỏ.',1150000,4,2,32,ARRAY['Wifi','Ban công','Bữa sáng','Bãi đỗ xe','Lò sưởi'],'/images/hero.png'),
('nha-mai-thai','Nhà Mái Thái','Nhà nguyên căn','Ba Vì, Hà Nội','Nhà mái thái giữa đồi thông, có hồ bơi nhỏ và khu BBQ ngoài trời.',2400000,8,4,90,ARRAY['Wifi','Hồ bơi','BBQ','Bếp','Điều hòa','Bãi đỗ xe'],'/images/hero.png'),
('nang-bien','Nắng Biển','Nguyên căn','55/1C Đường Cây Keo, phường Tam Bình, TP Hồ Chí Minh','Không gian mở đón nắng sớm và gió mát, phù hợp cho những ngày thư giãn bên người thân.',1490000,4,2,NULL,ARRAY['Bếp riêng','Wifi','Điều hòa'],'/images/placeholder.svg'),
('ban-may','Bản Mây','Nguyên căn','26/2 Đường số 12, phường Thủ Đức, TP Hồ Chí Minh','Nhà gỗ ấm cúng giữa thung lũng, view núi mây thoáng đãng, thích hợp để nghỉ ngơi và tĩnh tâm.',1290000,4,2,NULL,ARRAY['Bếp riêng','Wifi','Điều hòa'],'/images/placeholder.svg'),
('thong-reo','Thông Reo','Căn gác mái','26/2 Đường số 12, phường Thủ Đức, TP Hồ Chí Minh','Căn nhà nhỏ giữa thiên nhiên, không gian ấm áp và yên bình, lý tưởng để tạm rời nhịp sống vội vã.',990000,3,2,NULL,ARRAY['Nước nóng','Wifi','Điều hòa'],'/images/placeholder.svg')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO menu_items (name,category,description,price,image_url,sort_order) VALUES
('Cà phê sữa đá','Cà phê','Cà phê phin đậm vị pha cùng sữa đặc, dùng lạnh.',35000,'/images/drink-placeholder.svg',10),
('Cà phê muối','Cà phê','Cà phê phin phủ lớp kem muối béo nhẹ.',39000,'/images/drink-placeholder.svg',20),
('Bạc xỉu','Cà phê','Nhiều sữa, ít cà phê, ngọt dịu dễ uống.',35000,'/images/drink-placeholder.svg',30),
('Trà sữa trân châu','Trà sữa','Trà đen sữa thơm kèm trân châu đường đen dai mềm.',45000,'/images/drink-placeholder.svg',40),
('Trà sữa Thái xanh','Trà sữa','Vị trà Thái xanh thơm béo, dùng lạnh.',45000,'/images/drink-placeholder.svg',50),
('Matcha latte','Matcha','Matcha Nhật Bản đánh mịn cùng sữa tươi.',55000,'/images/drink-placeholder.svg',60),
('Matcha đá xay','Matcha','Matcha xay lạnh phủ kem, thích hợp ngày nóng.',59000,'/images/drink-placeholder.svg',70),
('Trà đào cam sả','Trà trái cây','Trà đào thanh mát, cam tươi và sả thơm.',49000,'/images/drink-placeholder.svg',80)
ON CONFLICT (name) DO NOTHING;
